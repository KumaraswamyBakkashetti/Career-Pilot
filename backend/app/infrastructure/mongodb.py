from time import perf_counter
from typing import Any

from pymongo import AsyncMongoClient
from pymongo.monitoring import (
    CommandFailedEvent,
    CommandListener,
    CommandStartedEvent,
    CommandSucceededEvent,
)

from app.core.config import Settings
from app.core.errors import ApplicationError
from app.core.tracing import record


class CommandTimer(CommandListener):
    """Durations only; commands and replies hold private data.

    The driver's own durations use the wall clock, which moves in 15 ms steps on Windows.
    """

    def __init__(self) -> None:
        self._started: dict[int, float] = {}

    def started(self, event: CommandStartedEvent) -> None:
        self._started[event.request_id] = perf_counter()

    def succeeded(self, event: CommandSucceededEvent) -> None:
        self._finished(event.request_id, "ok")

    def failed(self, event: CommandFailedEvent) -> None:
        self._finished(event.request_id, "error")

    def _finished(self, request_id: int, outcome: str) -> None:
        start = self._started.pop(request_id, None)
        if start is not None:
            record("mongodb", perf_counter() - start, outcome)


class MongoDBAdapter:
    def __init__(self, settings: Settings) -> None:
        self.settings = settings
        self.client: AsyncMongoClient[dict[str, Any]] | None = None

    async def start(self) -> None:
        timeout_ms = int(self.settings.dependency_timeout_seconds * 1000)
        self.client = AsyncMongoClient(
            self.settings.mongodb_uri.get_secret_value(),
            serverSelectionTimeoutMS=timeout_ms,
            connectTimeoutMS=timeout_ms,
            socketTimeoutMS=timeout_ms,
            timeoutMS=timeout_ms,
            maxPoolSize=20,
            appname="CareerPilot",
            event_listeners=[CommandTimer()],
            tz_aware=True,  # Without this the API returned UTC times that looked local.
        )

    def database(self) -> Any:
        if self.client is None:
            raise ApplicationError()
        return self.client[self.settings.mongodb_database]

    async def ping(self) -> None:
        if self.client is None:
            raise RuntimeError("MongoDB adapter is not initialized")
        await self.client[self.settings.mongodb_database].command("ping")

    async def close(self) -> None:
        if self.client is not None:
            try:
                await self.client.close()
            finally:
                self.client = None
