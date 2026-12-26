from datetime import UTC, datetime
from typing import Any

from pymongo import ReturnDocument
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

    async def start(self, record: dict[str, Any], replaces: str | None = None) -> bool:
        replaceable: list[dict[str, Any]] = [
            {"status": "failed"},
            {"expires_at": {"$lte": datetime.now(UTC)}},
        ]
        if replaces:
            replaceable.append({"status": "ready", "request_id": replaces})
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

    async def pages(self, search_id: str, since: datetime) -> list[dict[str, Any]] | None:
        try:
            value = await self.adapter.database().company_searches.find_one(
                {"_id": search_id, "searched_at": {"$gte": since}}
            )
            return value["pages"] if value else None
        except PyMongoError as exc:
            raise ApplicationError() from exc

    async def save_pages(self, record: dict[str, Any]) -> None:
        try:
            await self.adapter.database().company_searches.replace_one(
                {"_id": record["_id"]}, record, upsert=True
            )
        except PyMongoError as exc:
            raise ApplicationError() from exc

    async def spend(self, month: str) -> int:
        try:
            value = await self.adapter.database().company_search_usage.find_one_and_update(
                {"_id": month},
                {"$inc": {"used": 1}},
                upsert=True,
                return_document=ReturnDocument.AFTER,
            )
            return int(value["used"])
        except PyMongoError as exc:
            raise ApplicationError() from exc


class MongoAnswerRepository:
    """Answers to public questions, shared by all students."""

    def __init__(self, adapter: MongoDBAdapter) -> None:
        self.adapter = adapter

    async def get(self, answer_id: str) -> dict[str, Any] | None:
        try:
            value: dict[str, Any] | None = await self.adapter.database().question_answers.find_one(
                {"_id": answer_id}
            )
            return value
        except PyMongoError as exc:
            raise ApplicationError() from exc

    async def save(self, record: dict[str, Any]) -> None:
        try:
            await self.adapter.database().question_answers.replace_one(
                {"_id": record["_id"]}, record, upsert=True
            )
        except PyMongoError as exc:
            raise ApplicationError() from exc
