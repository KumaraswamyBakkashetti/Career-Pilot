from datetime import UTC, datetime
from typing import Any

from pymongo.errors import DuplicateKeyError, PyMongoError

from app.core.errors import ApplicationError
from app.infrastructure.mongodb import MongoDBAdapter


class MongoCompanyGuideRepository:
    """Guides hold public web findings only and are shared, so nothing says who searched."""

    def __init__(self, adapter: MongoDBAdapter) -> None:
        self.adapter = adapter

    def _guides(self) -> Any:
        return self.adapter.database().company_guides

    async def get(self, guide_id: str) -> dict[str, Any] | None:
        try:
            value: dict[str, Any] | None = await self._guides().find_one(
                {"_id": guide_id, "expires_at": {"$gt": datetime.now(UTC)}}
            )
            return value
        except PyMongoError as exc:
            raise ApplicationError() from exc

    async def start(self, record: dict[str, Any]) -> bool:
        replaceable = [{"status": "failed"}, {"expires_at": {"$lte": datetime.now(UTC)}}]
        try:
            await self._guides().replace_one(
                {"_id": record["_id"], "$or": replaceable}, record, upsert=True
            )
            return True
        except DuplicateKeyError:
            return False  # Another request started it first.
        except PyMongoError as exc:
            raise ApplicationError() from exc

    async def finish(self, guide_id: str, request_id: str, changes: dict[str, Any]) -> None:
        try:
            await self._guides().update_one(
                {"_id": guide_id, "request_id": request_id}, {"$set": changes}
            )
        except PyMongoError as exc:
            raise ApplicationError() from exc
