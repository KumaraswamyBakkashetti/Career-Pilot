from datetime import UTC, datetime, timedelta
from typing import Any
from uuid import uuid4

from pymongo import ASCENDING, ReturnDocument
from pymongo.errors import DuplicateKeyError, PyMongoError

from app.application.jobs import Job
from app.core.errors import ApplicationError
from app.core.logging import request_id_context
from app.infrastructure.mongodb import MongoDBAdapter

RETENTION = timedelta(days=7)


class MongoJobQueue:
    """Each claim gets a new owner, so a worker that lost its lease cannot change the job."""

    def __init__(self, adapter: MongoDBAdapter) -> None:
        self.adapter = adapter

    async def enqueue(self, kind: str, key: str, payload: dict[str, Any]) -> None:
        now = datetime.now(UTC)
        try:
            await self.adapter.database().jobs.insert_one(
                {
                    "_id": f"{kind}:{key}",
                    "kind": kind,
                    "payload": payload,
                    "state": "queued",
                    "attempts": 0,
                    "available_at": now,
                    "created_at": now,
                    "request_id": request_id_context.get(),
                }
            )
        except DuplicateKeyError:
            return  # The same work is already queued or finished.
        except PyMongoError as exc:
            raise ApplicationError() from exc

    async def claim(self, kinds: list[str], lease_seconds: int) -> Job | None:
        now = datetime.now(UTC)
        owner = uuid4().hex
        try:
            # A running job's available_at is its lease expiry, so one index serves both cases.
            value = await self.adapter.database().jobs.find_one_and_update(
                {
                    "state": {"$in": ["queued", "running"]},
                    "available_at": {"$lte": now},
                    "kind": {"$in": kinds},
                },
                {
                    "$set": {
                        "state": "running",
                        "owner": owner,
                        "available_at": now + timedelta(seconds=lease_seconds),
                    },
                    "$inc": {"attempts": 1},
                },
                sort=[("available_at", ASCENDING)],
                return_document=ReturnDocument.AFTER,
            )
        except PyMongoError as exc:
            raise ApplicationError() from exc
        if value is None:
            return None
        return Job(
            value["_id"],
            value["kind"],
            value["payload"],
            value["attempts"],
            owner,
            value.get("request_id"),
        )

    async def _update(self, job: Job, update: dict[str, Any]) -> bool:
        try:
            result = await self.adapter.database().jobs.update_one(
                {"_id": job.key, "state": "running", "owner": job.owner}, update
            )
            return bool(result.matched_count)
        except PyMongoError as exc:
            raise ApplicationError() from exc

    async def extend(self, job: Job, lease_seconds: int) -> bool:
        until = datetime.now(UTC) + timedelta(seconds=lease_seconds)
        return await self._update(job, {"$set": {"available_at": until}})

    async def complete(self, job: Job) -> None:
        await self._update(
            job, {"$set": {"state": "done", "expires_at": datetime.now(UTC) + RETENTION}}
        )

    async def retry(self, job: Job, delay_seconds: float, error: str) -> None:
        available = datetime.now(UTC) + timedelta(seconds=delay_seconds)
        await self._update(
            job, {"$set": {"state": "queued", "available_at": available, "error": error}}
        )

    async def release(self, job: Job) -> None:
        await self._update(
            job,
            {
                "$set": {"state": "queued", "available_at": datetime.now(UTC)},
                "$inc": {"attempts": -1},
            },
        )

    async def fail(self, job: Job, error: str) -> None:
        await self._update(
            job,
            {
                "$set": {
                    "state": "failed",
                    "error": error,
                    "expires_at": datetime.now(UTC) + RETENTION,
                }
            },
        )
