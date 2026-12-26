"""Ordered, idempotent MongoDB migrations.

Every step must be safe to run twice: replicas can start together, and a step can be
interrupted before it is recorded. Never edit a released step; append a new one.
"""

import logging
from collections.abc import Awaitable, Callable
from datetime import UTC, datetime
from typing import Any

from pymongo import ASCENDING, DESCENDING, IndexModel


async def _core_indexes(database: Any) -> None:
    await database.student_accounts.create_indexes(
        [IndexModel("student_id", unique=True), IndexModel("email", unique=True)]
    )
    await database.student_profiles.create_index("student_id", unique=True)
    await database.interview_sessions.create_indexes(
        [
            IndexModel("session_id", unique=True),
            IndexModel([("student_id", ASCENDING), ("updated_at", DESCENDING)]),
        ]
    )
    await database.resumes.create_indexes(
        [
            IndexModel("resume_id", unique=True),
            IndexModel([("student_id", ASCENDING), ("content_hash", ASCENDING)], unique=True),
            IndexModel([("student_id", ASCENDING), ("version", DESCENDING)], unique=True),
            IndexModel([("student_id", ASCENDING), ("active", ASCENDING)]),
        ]
    )
    await database.resume_processing_runs.create_indexes(
        [IndexModel("processing_id", unique=True), IndexModel("resume_id", unique=True)]
    )
    await database.skill_evidence.create_indexes(
        [
            IndexModel("evidence_id", unique=True),
            IndexModel([("student_id", ASCENDING), ("skill_id", ASCENDING)]),
            IndexModel([("student_id", ASCENDING), ("resume_id", ASCENDING)]),
        ]
    )
    await database.gap_analysis_runs.create_indexes(
        [
            IndexModel("run_id", unique=True),
            IndexModel([("student_id", ASCENDING), ("created_at", DESCENDING)]),
        ]
    )


async def _release_deleted_resume_hashes(database: Any) -> None:
    """Deleted resumes used to keep their hash, which blocked uploading the file again."""
    await database.resumes.update_many(
        {"status": "DELETED"},
        [{"$set": {"content_hash": {"$concat": ["deleted:", "$resume_id"]}}}],
    )


async def _security_and_jobs(database: Any) -> None:
    await database.rate_limits.create_index("expires_at", expireAfterSeconds=0)
    await database.revoked_tokens.create_index("expires_at", expireAfterSeconds=0)
    await database.jobs.create_indexes(
        [
            IndexModel([("state", ASCENDING), ("available_at", ASCENDING)]),
            IndexModel("expires_at", expireAfterSeconds=0),
        ]
    )
    await database.resumes.create_index([("status", ASCENDING), ("purged", ASCENDING)])


async def _password_resets(database: Any) -> None:
    await database.password_resets.create_indexes(
        [IndexModel("expires_at", expireAfterSeconds=0), IndexModel("student_id")]
    )


async def _bookmarks(database: Any) -> None:
    await database.bookmarks.create_index(
        [("student_id", ASCENDING), ("resource_id", ASCENDING)], unique=True
    )


async def _company_guides(database: Any) -> None:
    await database.company_guides.create_index("expires_at", expireAfterSeconds=0)


async def _company_searches(database: Any) -> None:
    await database.company_searches.create_index("expires_at", expireAfterSeconds=0)


MIGRATIONS: tuple[tuple[str, Callable[[Any], Awaitable[None]]], ...] = (
    ("001_core_indexes", _core_indexes),
    ("002_release_deleted_resume_hashes", _release_deleted_resume_hashes),
    ("003_security_and_jobs", _security_and_jobs),
    ("004_password_resets", _password_resets),
    ("005_bookmarks", _bookmarks),
    ("006_company_guides", _company_guides),
    ("007_company_searches", _company_searches),
)


async def migrate(database: Any) -> None:
    applied = {value["_id"] async for value in database.schema_migrations.find({}, {"_id": 1})}
    for name, step in MIGRATIONS:
        if name in applied:
            continue
        await step(database)
        await database.schema_migrations.update_one(
            {"_id": name}, {"$setOnInsert": {"applied_at": datetime.now(UTC)}}, upsert=True
        )
        logging.getLogger("careerpilot.migrations").info(
            "migration_applied", extra={"operation": name}
        )
