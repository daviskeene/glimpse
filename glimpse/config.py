"""Runtime configuration.

Every setting can be provided as an environment variable prefixed with ``GLIMPSE_``
(e.g. ``GLIMPSE_RUNNER=lambda``) or in a ``.env`` file in the working directory.
"""

from __future__ import annotations

from typing import Annotated, Literal

from pydantic import Field, field_validator
from pydantic_settings import BaseSettings, NoDecode, SettingsConfigDict

RunnerKind = Literal["docker", "lambda", "unsafe-local"]


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_prefix="GLIMPSE_",
        env_file=".env",
        env_file_encoding="utf-8",
        extra="ignore",
    )

    # --- server ---------------------------------------------------------------
    runner: RunnerKind = "docker"
    host: str = "127.0.0.1"
    port: int = 8000
    log_level: str = "info"
    # NoDecode: env values are plain comma-separated strings, not JSON.
    cors_origins: Annotated[list[str], NoDecode] = Field(default_factory=lambda: ["*"])
    trust_proxy: bool = False
    """Use ``X-Forwarded-For`` for the client address (only behind a trusted proxy)."""
    api_keys: Annotated[list[str], NoDecode] = Field(default_factory=list)
    """If non-empty, ``POST /v1/execute`` requires ``Authorization: Bearer <key>``."""
    rate_limit: str | None = "30/minute"
    """Per-client limit for ``POST /v1/execute`` as ``<count>/<second|minute|hour>``."""
    global_rate_limit: str | None = None
    """Limit for ``POST /v1/execute`` across *all* clients; protects a public instance."""
    client_ip_header: str | None = None
    """Header carrying the real client IP behind a proxy (e.g. ``CF-Connecting-IP``).
    Only used when ``trust_proxy`` is set; falls back to the last (proxy-appended)
    ``X-Forwarded-For`` entry. Only set it when the header is written by a proxy you control
    *and* nothing else can reach the origin, otherwise it is spoofable."""

    # --- request limits -------------------------------------------------------
    max_code_bytes: int = 64 * 1024
    max_stdin_bytes: int = 64 * 1024
    max_files: int = 64
    max_files_bytes: int = 256 * 1024
    """Combined size of the extra files in one request."""
    max_output_bytes: int = 64 * 1024
    default_timeout_s: float = 10.0
    max_timeout_s: float = 30.0

    # --- docker runner --------------------------------------------------------
    sandbox_image: str = "glimpse-sandbox"
    sandbox_pool_size: int = 4
    """Warm containers kept ready; idle ones cost ~1 MiB, so match ``sandbox_max_concurrency``."""
    sandbox_refill_concurrency: int = 2
    """How many pool containers are created at once while the pool is below target."""
    sandbox_max_concurrency: int = 4
    """Executions in flight at once. Rule of thumb: one per host vCPU (each sandbox gets
    ``sandbox_cpus``); more than that just makes concurrent runs slower."""
    sandbox_queue_timeout_s: float = 2.0
    """How long a request waits for a free slot before ``503``; ``0`` rejects immediately."""
    sandbox_queue_size: int = 16
    """Requests that may wait for a slot at once; beyond that, ``503`` immediately."""
    sandbox_memory_mb: int = 512
    sandbox_cpus: float = 1.0
    sandbox_pids_limit: int = 128
    sandbox_tmpfs_mb: int = 64
    sandbox_user: str = "sandbox"
    sandbox_runtime: str | None = None
    """OCI runtime for sandbox containers, as registered with the Docker daemon. Unset uses
    the daemon's default (``runc``, which shares the host kernel). ``runsc`` runs each
    sandbox under gVisor, whose user-space kernel stands between the code and the host."""

    # --- lambda runner --------------------------------------------------------
    lambda_function_name: str | None = None
    aws_region: str | None = None

    @field_validator("cors_origins", "api_keys", mode="before")
    @classmethod
    def _split_csv(cls, value: object) -> object:
        if isinstance(value, str):
            return [item.strip() for item in value.split(",") if item.strip()]
        return value

    @field_validator(
        "rate_limit", "global_rate_limit", "client_ip_header", "sandbox_runtime", mode="before"
    )
    @classmethod
    def _empty_is_none(cls, value: object) -> object:
        if isinstance(value, str) and value.strip().lower() in {"", "none", "off", "0"}:
            return None
        return value

    def clamp_timeout(self, requested: float | None) -> float:
        if requested is None:
            return self.default_timeout_s
        return max(1.0, min(float(requested), self.max_timeout_s))


def get_settings() -> Settings:
    return Settings()
