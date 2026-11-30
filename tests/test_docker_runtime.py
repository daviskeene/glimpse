"""How the Docker runner chooses the OCI runtime for sandboxes, against a stub daemon."""

from __future__ import annotations

from types import SimpleNamespace
from typing import Any

import pytest

from glimpse.execution import RunnerError
from glimpse.runners.docker import DockerRunner
from tests.conftest import make_settings


class StubDaemon:
    """Just enough of docker.DockerClient to start a runner with an empty pool."""

    def __init__(self) -> None:
        self.created: list[dict[str, Any]] = []
        self.images = SimpleNamespace(get=lambda image: None)
        self.containers = SimpleNamespace(create=self._create, list=lambda **kwargs: [])

    def info(self) -> dict[str, Any]:
        return {"DefaultRuntime": "runc", "Runtimes": {"runc": {}, "runsc": {}}}

    def ping(self) -> bool:
        return True

    def _create(self, image: str, **kwargs: Any) -> Any:
        self.created.append(kwargs)
        return SimpleNamespace(start=lambda: None)


async def test_default_runtime_is_the_daemons() -> None:
    daemon = StubDaemon()
    runner = DockerRunner(make_settings(sandbox_pool_size=0), client=daemon)  # type: ignore[arg-type]
    await runner.start()
    try:
        assert (await runner.health())["runtime"] == "runc"
        runner._create_container()
        assert daemon.created[0]["runtime"] is None
    finally:
        await runner.stop()


async def test_configured_runtime_is_used_for_every_sandbox() -> None:
    daemon = StubDaemon()
    settings = make_settings(sandbox_pool_size=0, sandbox_runtime="runsc")
    runner = DockerRunner(settings, client=daemon)  # type: ignore[arg-type]
    await runner.start()
    try:
        assert (await runner.health())["runtime"] == "runsc"
        runner._create_container()
        assert daemon.created[0]["runtime"] == "runsc"
    finally:
        await runner.stop()


async def test_unregistered_runtime_stops_startup() -> None:
    settings = make_settings(sandbox_pool_size=0, sandbox_runtime="kata")
    runner = DockerRunner(settings, client=StubDaemon())  # type: ignore[arg-type]
    with pytest.raises(RunnerError, match="'kata' is not registered"):
        await runner.start()
    await runner.stop()
