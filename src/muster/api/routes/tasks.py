"""Tasks: start one against a signed work order, inspect it, resume it after a crash."""

from __future__ import annotations

from typing import Any

from fastapi import APIRouter

from muster.api.deps import PrincipalDep, RuntimeDep
from muster.api.schemas import StartTaskRequest

router = APIRouter(prefix="/v1", tags=["tasks"])


@router.post("/tasks:start", status_code=201)
async def start_task(
    body: StartTaskRequest, runtime: RuntimeDep, principal: PrincipalDep
) -> dict[str, Any]:
    """Bind a task to a signed work order and return the tools it may use."""
    return await runtime.agents.start_task(
        workspace_id=principal.workspace_id,
        work_order_id=body.work_order_id,
        task_id=body.task_id,
        budget_usd=body.budget_usd,
    )


@router.get("/tasks/{task_id}")
async def get_task(task_id: str, runtime: RuntimeDep, principal: PrincipalDep) -> dict[str, Any]:
    """What remains: unused lines, spend, and whether the breaker has tripped."""
    return await runtime.agents.state(workspace_id=principal.workspace_id, task_id=task_id)


@router.post("/tasks/{task_id}:resume")
async def resume_task(
    task_id: str, runtime: RuntimeDep, principal: PrincipalDep
) -> dict[str, Any]:
    """Continue from the journal.

    Every intent with an unknown outcome is resolved by asking the downstream about its
    idempotency key -- committed if it acted, released if it never saw it, handed to a
    person if it cannot say. Unused lines show exactly what is left to do.
    """
    report = await runtime.agents.resume(
        workspace_id=principal.workspace_id, task_id=task_id
    )
    return report.as_dict()


@router.post("/tasks/{task_id}:clear-breaker")
async def clear_breaker(
    task_id: str, runtime: RuntimeDep, principal: PrincipalDep
) -> dict[str, Any]:
    """Let a stopped task run again. A person decides this, never the agent."""
    principal.require("admin", "signer")
    from muster.journal.repo import TaskRepo

    async with runtime.database.session(principal.workspace_id) as session:
        tasks = TaskRepo(session, principal.workspace_id)
        await tasks.set_status(task_id, "RUNNING")
        await tasks.reset_progress(task_id)
    return {"task_id": task_id, "status": "RUNNING"}
