from datetime import datetime
from typing import Protocol


class BookmarkRepository(Protocol):
    async def saved(self, student_id: str) -> dict[str, datetime]:
        """When each bookmarked resource was saved."""
        ...

    async def save(self, student_id: str, resource_id: str) -> None: ...
    async def remove(self, student_id: str, resource_id: str) -> None: ...
