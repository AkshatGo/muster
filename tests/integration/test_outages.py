from pathlib import Path
from typing import Any
from unittest.mock import AsyncMock

import httpx
import pytest
from typer.testing import CliRunner

from muster.cli import app
from muster.errors import Undecidable
from muster.leases import LeaseError, Leases, RedisLeases
from muster.plugs.model import ModelCall, PassthroughProvider
from muster.plugs.secrets import VaultSecretStore
from muster.worker.loops import Worker


@pytest.mark.parametrize("wire,status", [("openai", 429), ("anthropic", 503)])
async def test_provider_outage(wire: str, status: int) -> None:
    calls = 0

    def fail(request: httpx.Request) -> httpx.Response:
        nonlocal calls
        calls += 1
        return httpx.Response(
            status, headers={"Retry-After": "6"} if calls == 3 else {}, text="private"
        )

    async with httpx.AsyncClient(
        base_url="https://primary.test", transport=httpx.MockTransport(fail)
    ) as client:
        provider = PassthroughProvider(base_url="https://primary.test", api_key=None, client=client)
        with pytest.raises(Undecidable) as caught:
            await provider.complete(ModelCall(model="test", messages=[], wire=wire))
        assert caught.value.http_status == 503
        assert "private" not in str(caught.value)
        assert calls == 3


async def test_fallback_uses_own_key() -> None:
    def handle(request: httpx.Request) -> httpx.Response:
        if request.url.host == "primary.test":
            return httpx.Response(429, headers={"Retry-After": "60"})
        assert request.headers["authorization"] == "Bearer secondary"
        return httpx.Response(200, json={"choices": [{"message": {"content": "ok"}}]})

    def provider(host: str, key: str) -> PassthroughProvider:
        url = f"https://{host}.test"
        return PassthroughProvider(
            base_url=url,
            api_key=key,
            client=httpx.AsyncClient(base_url=url, transport=httpx.MockTransport(handle)),
        )

    primary = provider("primary", "primary")
    primary.fallback = provider("secondary", "secondary")
    try:
        assert (await primary.complete(ModelCall(model="test", messages=[]))).text == "ok"
    finally:
        await primary.aclose()


async def test_readiness_dependencies(api: httpx.AsyncClient, runtime: Any) -> None:
    cache = AsyncMock()
    runtime.redis = cache
    cache.ping.side_effect = ConnectionError("private")
    response = await api.get("/readyz")
    assert response.status_code == 503 and "private" not in response.text
    cache.ping.side_effect = None
    runtime.settings.require_worker_heartbeat = True
    cache.mget.return_value = ["ok"] * 3 + [None]
    assert (await api.get("/readyz")).status_code == 503
    cache.mget.return_value = ["ok"] * 4
    assert (await api.get("/readyz")).status_code == 200
    async with runtime.database.session() as session:
        from sqlalchemy import text

        await session.execute(text("PRAGMA query_only=ON"))
    assert (await api.get("/readyz")).status_code == 503
    assert (await api.get("/healthz")).status_code == 200


async def test_worker_recovers_after_failure(runtime: Any) -> None:
    worker = Worker(runtime=runtime)
    attempts = 0

    async def step() -> None:
        nonlocal attempts
        attempts += 1
        if attempts == 1:
            raise ConnectionError()
        worker.stop()

    await worker._loop(step, 0.001)
    assert attempts == 2
    assert not worker.healthy()


async def test_vault_outage_is_not_a_missing_key() -> None:
    responses = iter(
        [
            httpx.Response(503),
            httpx.Response(404),
            httpx.Response(200, json={"data": {"data": {"value": "ok"}}}),
        ]
    )
    async with httpx.AsyncClient(
        transport=httpx.MockTransport(lambda request: next(responses))
    ) as client:
        vault = VaultSecretStore(address="https://vault.test", token="test", client=client)
        with pytest.raises(httpx.HTTPStatusError):
            await vault.get_optional("key")
        assert await vault.get_optional("key") is None
        assert await vault.get("key") == await vault.get("key") == "ok"


def test_cli_eval_errors(tmp_path: Path) -> None:
    runner = CliRunner()
    for expected in ("no scenarios", "invalid scenario corpus"):
        result = runner.invoke(app, ["eval", "--attacks", str(tmp_path)])
        assert result.exit_code != 0 and expected in result.output
        (tmp_path / "invalid.json").write_text("{")


def test_demo_cli() -> None:
    result = CliRunner().invoke(app, ["demo", "--json"])
    assert result.exit_code == 0, result.exception


async def test_redis_acquisition_failure_is_safe() -> None:
    from redis.exceptions import RedisError

    cache = AsyncMock()
    cache.set.side_effect = RedisError("private")
    with pytest.raises(LeaseError) as caught:
        async with Leases(RedisLeases(cache)).hold("key"):
            pytest.fail("entered without coordination")
    assert caught.value.http_status == 503
    assert "private" not in str(caught.value.to_dict())
