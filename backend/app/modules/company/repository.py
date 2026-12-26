from datetime import datetime
from typing import Any, Protocol


class CompanyGuideRepository(Protocol):
    async def get(self, guide_id: str) -> dict[str, Any] | None: ...

    async def start(self, record: dict[str, Any], replaces: str | None = None) -> bool:
        """Save a queued guide, unless one exists that is not the finished one it replaces."""
        ...

    async def finish(self, guide_id: str, request_id: str, changes: dict[str, Any]) -> None: ...

    async def pages(self, search_id: str, since: datetime) -> list[dict[str, Any]] | None:
        """What an earlier search found, when it is not older than `since`."""
        ...

    async def save_pages(self, record: dict[str, Any]) -> None: ...

    async def spend(self, month: str) -> int:
        """Count one search, and say how many this month has had."""
        ...
