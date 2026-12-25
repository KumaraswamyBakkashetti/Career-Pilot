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
    """Durations only; commands and replies hold private data."""

    def started(self, event: CommandStartedEvent) -> None:
        return

    def succeeded(self, event: CommandSucceededEvent) -> None:
        record("mongodb", event.duration_micros / 1_000_000)

    def failed(self, event: CommandFailedEvent) -> None:
        record("mongodb", event.duration_micros / 1_000_000, "error")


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
