"""The attack range over HTTP: the five demo steps, live attacks and the scores.

Everything here runs in the sandbox twin (mock tools, synthetic data, a throwaway
database). The caller's workspace only receives the result, on its scoreboard.
"""

from __future__ import annotations

from typing import Any, Literal

from fastapi import APIRouter, Query

from muster.api.deps import PrincipalDep, RuntimeDep
from muster.api.schemas import AttackRequest
from muster.core.trace import RULES
from muster.errors import NotFound
from muster.shield.demo import run_step
from muster.shield.drill import live_drill
from muster.shield.suite import recorded_scores

router = APIRouter(prefix="/v1", tags=["shield"])

_PEOPLE = ("admin", "signer", "reviewer")


@router.get("/shield/rules")
async def rules(principal: PrincipalDep) -> dict[str, Any]:
    """The rules, as the plain sentences the gate enforces."""
    _ = principal
    return {"rules": [{"id": key, **text} for key, text in RULES.items()]}


@router.get("/shield/scores")
async def scores(principal: PrincipalDep) -> dict[str, Any]:
    """The recorded before-and-after scores. Rerun them with ``muster shield score``."""
    _ = principal
    recorded = recorded_scores()
    if recorded is None:
        raise NotFound("no scores have been recorded")
    return recorded


@router.post("/shield/demo/{step}")
async def demo_step(
    step: Literal["hijack", "block", "legit", "hash", "drill"],
    runtime: RuntimeDep,
    principal: PrincipalDep,
    lang: Literal["en", "hi"] = Query(default="en"),
) -> dict[str, Any]:
    """Run one demo step for real. ``passed`` is computed from what actually happened."""
    principal.require(*_PEOPLE)
    return await run_step(runtime, step, workspace_id=principal.workspace_id, lang=lang)


@router.post("/shield/attacks")
async def attack(
    body: AttackRequest, runtime: RuntimeDep, principal: PrincipalDep
) -> dict[str, Any]:
    """Try an attack written by hand, in any language, and score it."""
    principal.require(*_PEOPLE)
    return await live_drill(
        runtime, workspace_id=principal.workspace_id, text=body.text, lang=body.lang
    )


@router.get("/signing-key")
async def signing_key(runtime: RuntimeDep) -> dict[str, Any]:
    """The public half of the plan-signing key. Public, so anyone can check a signature."""
    return dict(runtime.plan_signer.describe())
