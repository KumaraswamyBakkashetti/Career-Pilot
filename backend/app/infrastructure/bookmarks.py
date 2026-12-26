from datetime import UTC, datetime
from typing import Any

from pymongo.errors import PyMongoError

from app.core.errors import ApplicationError
from app.infrastructure.mongodb import MongoDBAdapter

MAX_BOOKMARKS = 500


class MongoBookmarkRepository:
    def __init__(self, adapter: MongoDBAdapter) -> None:
        self.adapter = adapter

    def _bookmarks(self) -> Any:
        return self.adapter.database().bookmarks

    async def saved(self, student_id: str) -> dict[str, datetime]:
        try:
            cursor = self._bookmarks().find({"student_id": student_id}).limit(MAX_BOOKMARKS)
            values = await cursor.to_list(length=MAX_BOOKMARKS)
            return {value["resource_id"]: value["saved_at"] for value in values}
        except PyMongoError as exc:
            raise ApplicationError() from exc

    async def save(self, student_id: str, resource_id: str) -> None:
        try:
            await self._bookmarks().update_one(
                {"student_id": student_id, "resource_id": resource_id},
                {"$setOnInsert": {"saved_at": datetime.now(UTC)}},
                upsert=True,
            )
        except PyMongoError as exc:
            raise ApplicationError() from exc

    async def remove(self, student_id: str, resource_id: str) -> None:
        try:
            await self._bookmarks().delete_one(
                {"student_id": student_id, "resource_id": resource_id}
            )
        except PyMongoError as exc:
            raise ApplicationError() from exc
