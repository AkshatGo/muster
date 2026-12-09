"""The agent-facing service: run a task against a signed work order.

This is what the SDK and the MCP server both call. It owns the two things an agent
needs and nothing else: a model call that is costed and broken when it loops, and a
tool call that is gated, journalled and executed exactly once.
"""

from __future__ import annotations

from collections.abc import Mapping, Sequence
from typing import Any

from muster.clock import SYSTEM_CLOCK, Clock
from muster.core.canonical import stable_id
from muster.core.models import Intent, WorkOrder, WorkOrderStatus
from muster.errors import WorkOrderState
from muster.journal.db import Database
from muster.journal.repo import TaskRepo, WorkOrderRepo
from muster.plugs.action import ActionPlug, ExecutionResult
from muster.plugs.model import ModelCall, ModelPlug, PlugResult
from muster.plugs.recovery import Recovery, RecoveryReport


class AgentService:
    def __init__(
        self,
        *,
        database: Database,
        action_plug: ActionPlug,
        model_plug: ModelPlug,
        recovery: Recovery,
        clock: Clock = SYSTEM_CLOCK,
    ) -> None:
        self.database = database
        self.action_plug = action_plug
        self.model_plug = model_plug
        self.recovery = recovery
        self.clock = clock

    async def start_task(
        self,
        *,
        workspace_id: str,
        work_order_id: str,
        task_id: str | None = None,
        budget_usd: Any | None = None,
    ) -> dict[str, Any]:
        """Bind a task to a signed work order and hand back what it may do.

        A draft work order cannot start a task: the agent waits for the signature, which
        is what "sign once, then run" means in practice.
        """
        async with self.database.session(workspace_id) as session:
            work_order = await WorkOrderRepo(session, workspace_id).get(work_order_id)
            if work_order.status is not WorkOrderStatus.SIGNED:
                raise WorkOrderState(
                    f"work order {work_order_id} is {work_order.status}; it must be SIGNED",
                    status=work_order.status.value,
                )
            resolved = task_id or f"task_{work_order_id}"
            await TaskRepo(session, workspace_id).ensure(
                resolved, work_order_id=work_order_id, budget_usd=budget_usd
            )
        return {
            "task_id": resolved,
            "work_order_id": work_order_id,
            "instructions": work_order.instructions,
            "tools": tool_schemas(work_order),
            "open_lines": len(work_order.open_lines),
            "expires_at": work_order.expires_at.isoformat() if work_order.expires_at else None,
        }

    async def call_tool(
        self,
        *,
        workspace_id: str,
        task_id: str,
        tool: str,
        target: str,
        arguments: Mapping[str, Any],
        work_order_id: str | None = None,
        intent_id: str | None = None,
        actor_id: str = "agent",
        record_facts: Mapping[str, Any] | None = None,
        quoted_text: Sequence[str] = (),
        source_key: str | None = None,
    ) -> ExecutionResult:
        """One gated tool call. The intent id makes the attempt itself idempotent."""
        async with self.database.read_session(workspace_id) as session:
            task = await TaskRepo(session, workspace_id).ensure(task_id)
            resolved_work_order = work_order_id or task.work_order_id

        intent = Intent(
            intent_id=intent_id
            or stable_id("IN", workspace_id, task_id, tool, target, arguments),
            workspace_id=workspace_id,
            task_id=task_id,
            tool=tool,
            target=target,
            arguments=dict(arguments),
            work_order_id=resolved_work_order,
            requested_by=actor_id,
            created_at=self.clock.now(),
        )
        return await self.action_plug.execute(
            intent,
            actor_id=actor_id,
            record_facts=record_facts,
            quoted_text=quoted_text,
            source_key=source_key,
        )

    async def complete(
        self,
        *,
        workspace_id: str,
        task_id: str,
        call: ModelCall,
        actor_id: str = "agent",
    ) -> PlugResult:
        return await self.model_plug.complete(
            workspace_id=workspace_id, task_id=task_id, call=call, actor_id=actor_id
        )

    async def resume(self, *, workspace_id: str, task_id: str) -> RecoveryReport:
        return await self.recovery.resume(workspace_id=workspace_id, task_id=task_id)

    async def state(self, *, workspace_id: str, task_id: str) -> dict[str, Any]:
        """What remains: unused lines, spend, and whether the breaker has tripped."""
        async with self.database.read_session(workspace_id) as session:
            task = await TaskRepo(session, workspace_id).get(task_id)
            lines = (
                await WorkOrderRepo(session, workspace_id).open_lines(task.work_order_id)
                if task.work_order_id
                else []
            )
        return {
            "task_id": task_id,
            "status": task.status,
            "work_order_id": task.work_order_id,
            "spend_usd": str(task.spend_usd or 0),
            "budget_usd": str(task.budget_usd) if task.budget_usd is not None else None,
            "cycles_since_line": task.cycles_since_line,
            "tripped_reason": task.tripped_reason,
            "open_lines": [
                {
                    "line_id": line.line_id,
                    "tool": line.tool,
                    "target": line.target,
                    "uses_left": line.uses_left,
                    "max_amount": str(line.limits.max_amount)
                    if line.limits.max_amount is not None
                    else None,
                }
                for line in lines
            ],
        }


def tool_schemas(work_order: WorkOrder) -> list[dict[str, Any]]:
    """JSON-schema tool definitions derived from the signed lines.

    The agent is told what it may do, in the shape its framework expects, and the
    schema names the exact targets -- so a well-behaved agent does not even try the
    actions that would be refused.
    """
    by_tool: dict[str, list[str]] = {}
    amount_fields: dict[str, str] = {}
    for line in work_order.open_lines:
        by_tool.setdefault(line.tool, []).append(line.target)
        amount_fields[line.tool] = line.limits.amount_field
    schemas: list[dict[str, Any]] = []
    for tool, targets in sorted(by_tool.items()):
        properties: dict[str, Any] = {
            "target": {
                "type": "string",
                "enum": sorted(set(targets)),
                "description": "the record this action applies to",
            },
            amount_fields.get(tool, "amount"): {
                "type": "string",
                "description": "exact decimal amount, within the line's limit",
            },
            "payee": {
                "type": "string",
                "description": "must equal the record's payment method; free text is refused",
            },
        }
        schemas.append(
            {
                "name": tool,
                "description": (
                    f"{tool.replace('_', ' ')} for a listed record. Every call must match an "
                    "unused line on the signed work order."
                ),
                "input_schema": {
                    "type": "object",
                    "properties": properties,
                    "required": ["target"],
                    "additionalProperties": False,
                },
            }
        )
    return schemas


__all__ = ["AgentService", "tool_schemas"]
