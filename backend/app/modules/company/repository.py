from typing import Any, Protocol


class CompanyGuideRepository(Protocol):
    async def get(self, guide_id: str) -> dict[str, Any] | None: ...

    async def start(self, record: dict[str, Any]) -> bool:
        """Save a queued guide, unless a usable one exists already."""
        ...

    async def finish(self, guide_id: str, request_id: str, changes: dict[str, Any]) -> None: ...
