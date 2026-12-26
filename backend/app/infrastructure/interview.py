from datetime import UTC, datetime
from typing import Any, cast

from pymongo import DESCENDING, ReturnDocument
from pymongo.errors import PyMongoError

from app.core.errors import ApplicationError
from app.infrastructure.mongodb import MongoDBAdapter

MAX_SCORED = 200


class MongoInterviewRepository:
    def __init__(self, adapter: MongoDBAdapter) -> None:
        self.adapter = adapter

    def _sessions(self) -> Any:
        return self.adapter.database().interview_sessions

    async def create(self, record: dict[str, Any]) -> None:
        try:
            await self._sessions().insert_one(dict(record))
        except PyMongoError as exc:
            raise ApplicationError() from exc

    async def get(self, student_id: str, session_id: str) -> dict[str, Any] | None:
        try:
            value = await self._sessions().find_one(
                {"student_id": student_id, "session_id": session_id}, {"_id": 0}
            )
            return cast(dict[str, Any] | None, value)
        except PyMongoError as exc:
            raise ApplicationError() from exc

    async def recent(self, student_id: str) -> list[dict[str, Any]]:
        try:
            cursor = (
                self._sessions()
                .find({"student_id": student_id}, {"_id": 0, "context": 0})
                .sort("updated_at", DESCENDING)
                .limit(50)
            )
            return cast(list[dict[str, Any]], await cursor.to_list(length=50))
        except PyMongoError as exc:
            raise ApplicationError() from exc

    async def scored(self, student_id: str) -> list[dict[str, Any]]:
        try:
            cursor = (
                self._sessions()
                .find(
                    {
                        "student_id": student_id,
                        "feedback.status": "ready",
                        "turns.skill_id": {"$type": "string"},
                    },
                    {
                        "_id": 0,
                        "session_id": 1,
                        "created_at": 1,
                        "turns.skill_id": 1,
                        "feedback.result.categories": 1,
                    },
                )
                .sort("created_at", DESCENDING)
                .limit(MAX_SCORED)
            )
            return cast(list[dict[str, Any]], await cursor.to_list(length=MAX_SCORED))
        except PyMongoError as exc:
            raise ApplicationError() from exc

    async def replace_if(
        self, record: dict[str, Any], changes: dict[str, Any]
    ) -> dict[str, Any] | None:
        version = record.get("version", 0)
        try:
            value = await self._sessions().find_one_and_update(
                {
                    "student_id": record["student_id"],
                    "session_id": record["session_id"],
                    # Sessions saved before versions existed have no version field.
                    "version": version if version else {"$in": [None, 0]},
                },
                {
                    "$set": {
                        **changes,
                        "version": version + 1,
                        "updated_at": datetime.now(UTC),
                    }
                },
                projection={"_id": 0},
                return_document=ReturnDocument.AFTER,
            )
            return cast(dict[str, Any] | None, value)
        except PyMongoError as exc:
            raise ApplicationError() from exc

    async def save_feedback(
        self, student_id: str, session_id: str, request_id: str, feedback: dict[str, Any]
    ) -> bool:
        try:
            result = await self._sessions().update_one(
                {
                    "student_id": student_id,
                    "session_id": session_id,
                    "feedback.request_id": request_id,
                },
                {"$set": {"feedback": feedback}, "$inc": {"version": 1}},
            )
            return bool(result.matched_count)
        except PyMongoError as exc:
            raise ApplicationError() from exc

    async def delete(self, student_id: str, session_id: str) -> bool:
        try:
            result = await self._sessions().delete_one(
                {"student_id": student_id, "session_id": session_id}
            )
            return bool(result.deleted_count)
        except PyMongoError as exc:
            raise ApplicationError() from exc
