from collections.abc import Iterator

import pytest
from fastapi.testclient import TestClient

from app.core.config import Settings
from app.main import create_app


class Probe:
    """Boundary fake records lifecycle; API, middleware and health service remain real."""

    def __init__(self, available: bool = True) -> None:
        self.available = available
        self.started = 0
        self.closed = 0
        self.pings = 0

    async def start(self) -> None:
        self.started += 1

    async def ping(self) -> None:
        self.pings += 1
        if not self.available:
            raise ConnectionError("secret-password-do-not-expose")

    async def close(self) -> None:
        self.closed += 1


@pytest.fixture(autouse=True)
def no_real_services(monkeypatch: pytest.MonkeyPatch) -> None:
    """A model or search key on the developer's computer must not make a test pass."""
    monkeypatch.setenv("CP_INTERVIEW_LLM_URL", "http://127.0.0.1:9")
    monkeypatch.setenv("CP_TAVILY_URL", "http://127.0.0.1:9")
    monkeypatch.setenv("CP_TAVILY_API_KEY", "")
    monkeypatch.setenv("CP_GROQ_URL", "http://127.0.0.1:9")
    monkeypatch.setenv("CP_GROQ_API_KEY", "")


@pytest.fixture
def settings() -> Settings:
    return Settings(_env_file=None, app_env="test", dependency_timeout_seconds=0.1)


@pytest.fixture
def probes() -> dict[str, Probe]:
    return {"mongodb": Probe(), "neo4j": Probe()}


@pytest.fixture
def client(settings: Settings, probes: dict[str, Probe]) -> Iterator[TestClient]:
    with TestClient(create_app(settings, dict(probes))) as session:
        yield session
