"""Settings.

Everything that differs between a laptop, a design-partner pilot and a regulated
customer's own cloud lives here, read from the environment with a ``MUSTER_`` prefix.
Defaults are the safe ones: fail closed, drills on, no cross-tenant shortcuts.
"""

from __future__ import annotations

from datetime import timedelta
from decimal import Decimal
from functools import lru_cache
from typing import Literal

from pydantic import Field, SecretStr, field_validator
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_prefix="MUSTER_", env_file=".env", env_file_encoding="utf-8", extra="ignore"
    )

    environment: Literal["dev", "test", "staging", "production"] = "dev"
    service_name: str = "muster"
    log_level: str = "INFO"
    log_json: bool = True

    database_url: str = "postgresql+asyncpg://muster:muster@localhost:5432/muster"
    database_pool_size: int = 10
    database_statement_timeout_ms: int = 15_000
    redis_url: str = "redis://localhost:6379/0"
    use_redis: bool = True

    api_host: str = "0.0.0.0"  # noqa: S104 - container-facing by design
    api_port: int = 8080
    console_enabled: bool = True
    docs_enabled: bool = True
    cors_origins: list[str] = Field(default_factory=list)

    secret_key: SecretStr = SecretStr("dev-only-change-me")
    webhook_signing_key: SecretStr = SecretStr("dev-only-change-me")
    export_signing_key: SecretStr = SecretStr("dev-only-change-me")
    dev_auth_enabled: bool = True

    oidc_issuer: str | None = None
    oidc_client_id: str | None = None
    oidc_client_secret: SecretStr | None = None

    model_provider: Literal["echo", "litellm", "passthrough"] = "echo"
    model_upstream_base_url: str | None = None
    model_upstream_api_key: SecretStr | None = None
    replay_cache_enabled: bool = True
    replay_cache_ttl: timedelta = timedelta(hours=24)

    drill_rate: float = 0.015
    drill_warmup_rate: float = 0.05
    drills_enabled: bool = True

    card_ttl: timedelta = timedelta(minutes=30)
    two_approver_threshold: Decimal = Decimal("500.00")
    loaded_wage_per_hour: Decimal = Decimal("65.00")

    breaker_idle_cycles: int = 4
    breaker_budget_fraction: Decimal = Decimal("0.25")
    tool_timeout_seconds: float = 20.0
    tool_max_attempts: int = 3

    journal_retention_days: int = 400
    pii_masking_enabled: bool = True
    object_store_bucket: str | None = None
    object_store_endpoint: str | None = None

    metrics_enabled: bool = True
    otel_exporter_endpoint: str | None = None

    @field_validator("drill_rate", "drill_warmup_rate")
    @classmethod
    def _rate_range(cls, value: float) -> float:
        if not 0.0 <= value <= 1.0:
            raise ValueError("drill rates must lie in [0, 1]")
        return value

    @property
    def is_production(self) -> bool:
        return self.environment == "production"

    @property
    def sqlite(self) -> bool:
        return self.database_url.startswith("sqlite")

    def production_warnings(self) -> list[str]:
        """Settings that must not stay at their development defaults in production."""
        problems: list[str] = []
        if not self.is_production:
            return problems
        for name in ("secret_key", "webhook_signing_key", "export_signing_key"):
            value = getattr(self, name)
            if value.get_secret_value().startswith("dev-only"):
                problems.append(f"{name} is still the development default")
        if self.dev_auth_enabled:
            problems.append("dev_auth_enabled must be false in production")
        if self.sqlite:
            problems.append("sqlite is not a production database for the journal")
        if self.docs_enabled:
            problems.append("docs_enabled exposes the schema publicly; disable it")
        return problems


@lru_cache(maxsize=1)
def get_settings() -> Settings:
    return Settings()


def reset_settings_cache() -> None:
    get_settings.cache_clear()
