"""The model plug's HTTP surface: OpenAI- and Anthropic-compatible.

Point an agent at ``/v1`` with a Muster key and nothing else changes: the request is
forwarded, the tokens and cost are journalled against the task, finished steps replay
from cache, and a looping agent is stopped by the breaker rather than by a bill.
"""

from __future__ import annotations

from typing import Any

from fastapi import APIRouter, Header, Request

from muster.api.deps import PrincipalDep, RuntimeDep
from muster.plugs.model import (
    from_anthropic_request,
    from_openai_request,
    to_anthropic_response,
    to_openai_response,
)
from muster.telemetry import MODEL_SPEND

router = APIRouter(prefix="/v1", tags=["model plug"])

TASK_HEADER = "x-muster-task"


@router.post("/chat/completions")
async def chat_completions(
    request: Request,
    runtime: RuntimeDep,
    principal: PrincipalDep,
    x_muster_task: str | None = Header(default=None),
) -> dict[str, Any]:
    """OpenAI-compatible completions, costed and journalled against a task."""
    body = await request.json()
    call = from_openai_request(body)
    task_id = x_muster_task or str(body.get("user") or "task_unassigned")
    result = await runtime.agents.complete(
        workspace_id=principal.workspace_id,
        task_id=task_id,
        call=call,
        actor_id=principal.actor_id,
    )
    MODEL_SPEND.labels(result.reply.model).inc(float(result.cost_usd))
    response = to_openai_response(result.reply, request_id=f"chatcmpl_{task_id}")
    response["muster"] = {
        "task_id": task_id,
        "cost_usd": str(result.cost_usd),
        "replayed": result.replayed,
        "saved_usd": str(result.saved_usd),
        "latency_ms": result.latency_ms,
    }
    return response


@router.post("/messages")
async def anthropic_messages(
    request: Request,
    runtime: RuntimeDep,
    principal: PrincipalDep,
    x_muster_task: str | None = Header(default=None),
) -> dict[str, Any]:
    """Anthropic Messages-compatible, with the same accounting and breaker."""
    body = await request.json()
    call = from_anthropic_request(body)
    task_id = x_muster_task or str(body.get("metadata", {}).get("user_id") or "task_unassigned")
    result = await runtime.agents.complete(
        workspace_id=principal.workspace_id,
        task_id=task_id,
        call=call,
        actor_id=principal.actor_id,
    )
    MODEL_SPEND.labels(result.reply.model).inc(float(result.cost_usd))
    response = to_anthropic_response(result.reply, request_id=f"msg_{task_id}")
    response["muster"] = {
        "task_id": task_id,
        "cost_usd": str(result.cost_usd),
        "replayed": result.replayed,
        "saved_usd": str(result.saved_usd),
        "latency_ms": result.latency_ms,
    }
    return response


@router.get("/models")
async def list_models(runtime: RuntimeDep, principal: PrincipalDep) -> dict[str, Any]:
    """The models Muster has prices for. Unpriced models fall back to the default."""
    _ = principal
    return {
        "object": "list",
        "data": [
            {
                "id": model,
                "object": "model",
                "owned_by": "anthropic",
                "input_per_mtok": str(price.input_per_mtok),
                "output_per_mtok": str(price.output_per_mtok),
            }
            for model, price in sorted(runtime.model_plug.cost_policy.prices.items())
        ],
    }
