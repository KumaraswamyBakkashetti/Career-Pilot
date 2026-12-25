from datetime import datetime

from pymongo import ReturnDocument
from pymongo.errors import DuplicateKeyError, PyMongoError

from app.core.errors import ApplicationError
from app.infrastructure.mongodb import MongoDBAdapter


class MongoSecurityStore:
    """Shared by every replica. TTL indexes remove expired counters and tokens."""

    def __init__(self, adapter: MongoDBAdapter) -> None:
        self.adapter = adapter

    async def hit(self, key: str, expires_at: datetime) -> int:
        try:
            for attempt in range(2):
                try:
                    value = await self.adapter.database().rate_limits.find_one_and_update(
                        {"_id": key},
                        {"$inc": {"count": 1}, "$setOnInsert": {"expires_at": expires_at}},
                        upsert=True,
                        return_document=ReturnDocument.AFTER,
                    )
                    return int(value["count"])
                except DuplicateKeyError:
                    if attempt:  # Two first attempts raced; the retry finds the document.
                        raise
            raise ApplicationError()
        except PyMongoError as exc:
            raise ApplicationError() from exc

    async def forget(self, key: str) -> None:
        try:
            await self.adapter.database().rate_limits.delete_one({"_id": key})
        except PyMongoError as exc:
            raise ApplicationError() from exc

    async def revoke(self, token_id: str, expires_at: datetime) -> None:
        try:
            await self.adapter.database().revoked_tokens.update_one(
                {"_id": token_id}, {"$set": {"expires_at": expires_at}}, upsert=True
            )
        except PyMongoError as exc:
            raise ApplicationError() from exc

    async def is_revoked(self, token_id: str) -> bool:
        try:
            value = await self.adapter.database().revoked_tokens.find_one(
                {"_id": token_id}, {"_id": 1}
            )
            return value is not None
        except PyMongoError as exc:
            raise ApplicationError() from exc
