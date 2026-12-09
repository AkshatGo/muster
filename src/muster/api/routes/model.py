"""The model plug's HTTP surface: OpenAI- and Anthropic-compatible.

Point an agent at ``/v1`` with a Muster key and nothing else changes: the request is
forwarded, the tokens and cost are journalled against the task, finished steps replay
from cache, and a looping agent is stopped by the breaker rather than by a bill.
"""

from __future__ import annotations

from collections.abc import AsyncIterator
from typing import Any

from fastapi import APIRouter, Header, Request
from fastapi.responses import StreamingResponse

from muster.api.deps import PrincipalDep, RuntimeDep
from muster.core.canonical import canonical_json
from muster.plugs.model import (
    anthropic_stream_events,
    from_anthropic_request,
    from_openai_request,
    openai_stream_chunks,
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
) -> Any:
    """OpenAI-compatible completions, costed and journalled against a task.

    ``stream: true`` is honoured. The reply is computed in full before the first chunk
    leaves, because the plug must cost the call and apply the spend-without-progress
    breaker before anything reaches the agent -- so a streaming client works unchanged,
    and nothing is handed back that the gate has not accounted for.
    """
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
    request_id = f"chatcmpl_{task_id}"
    if call.stream:
        return StreamingResponse(
            _sse(openai_stream_chunks(result.reply, request_id=request_id), done=True),
            media_type="text/event-stream",
            headers={"x-muster-cost-usd": str(result.cost_usd)},
        )

    response = to_openai_response(result.reply, request_id=request_id)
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
) -> Any:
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
    request_id = f"msg_{task_id}"
    if call.stream:
        return StreamingResponse(
            _sse_named(anthropic_stream_events(result.reply, request_id=request_id)),
            media_type="text/event-stream",
            headers={"x-muster-cost-usd": str(result.cost_usd)},
        )

    response = to_anthropic_response(result.reply, request_id=request_id)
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


async def _sse(chunks: list[dict[str, Any]], *, done: bool) -> AsyncIterator[bytes]:
    """OpenAI-style server-sent events."""
    for chunk in chunks:
        yield f"data: {canonical_json(chunk, allow_floats=True)}\n\n".encode()
    if done:
        yield b"data: [DONE]\n\n"


async def _sse_named(events: list[tuple[str, dict[str, Any]]]) -> AsyncIterator[bytes]:
    """Anthropic-style named server-sent events."""
    for name, payload in events:
        body = canonical_json(payload, allow_floats=True)
        yield f"event: {name}\ndata: {body}\n\n".encode()
