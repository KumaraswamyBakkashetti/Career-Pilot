from datetime import UTC, datetime
from typing import Any, cast

from pymongo import ASCENDING, DESCENDING, ReturnDocument
from pymongo.errors import DuplicateKeyError, PyMongoError

from app.core.errors import ApplicationError
from app.infrastructure.migrations import migrate
from app.infrastructure.mongodb import MongoDBAdapter
from app.modules.student.models import (
    GapAnalysisRun,
    ProcessingRun,
    ResumeRecord,
    SkillEvidence,
    StudentProfile,
)
from app.modules.student.repository import DeletedResume


class MongoStudentRepository:
    def __init__(self, adapter: MongoDBAdapter) -> None:
        self.adapter = adapter

    def database(self) -> Any:
        return self.adapter.database()

    async def initialize(self) -> None:
        try:
            await migrate(self.database())
        except PyMongoError as exc:
            raise ApplicationError() from exc

    async def create_account(
        self, student_id: str, email: str, password_hash: str, profile: StudentProfile
    ) -> None:
        database = self.database()
        try:
            # Standalone MongoDB has no multi-document transactions; compensate account insert.
            await database.student_accounts.insert_one(
                {"student_id": student_id, "email": email, "password_hash": password_hash}
            )
            try:
                await database.student_profiles.insert_one(profile.model_dump(mode="python"))
            except Exception:
                await database.student_accounts.delete_one({"student_id": student_id})
                raise
        except DuplicateKeyError as exc:
            raise ApplicationError("ACCOUNT_EXISTS") from exc
        except PyMongoError as exc:
            raise ApplicationError() from exc

    async def account_by_email(self, email: str) -> dict[str, object] | None:
        try:
            value = await self.database().student_accounts.find_one({"email": email}, {"_id": 0})
            return cast(dict[str, object] | None, value)
        except PyMongoError as exc:
            raise ApplicationError() from exc

    async def account_by_id(self, student_id: str) -> dict[str, object] | None:
        try:
            value = await self.database().student_accounts.find_one(
                {"student_id": student_id}, {"_id": 0}
            )
            return cast(dict[str, object] | None, value)
        except PyMongoError as exc:
            raise ApplicationError() from exc

    async def session_version(self, student_id: str) -> int | None:
        try:
            value = await self.database().student_accounts.find_one(
                {"student_id": student_id}, {"_id": 0, "session_version": 1}
            )
            return None if value is None else int(value.get("session_version", 0))
        except PyMongoError as exc:
            raise ApplicationError() from exc

    async def set_password(self, student_id: str, password_hash: str) -> int | None:
        database = self.database()
        try:
            value = await database.student_accounts.find_one_and_update(
                {"student_id": student_id},
                {"$set": {"password_hash": password_hash}, "$inc": {"session_version": 1}},
                projection={"_id": 0, "session_version": 1},
                return_document=ReturnDocument.AFTER,
            )
            if value is None:
                return None
            await database.password_resets.delete_many({"student_id": student_id})
            return int(value["session_version"])
        except PyMongoError as exc:
            raise ApplicationError() from exc

    async def save_reset(self, token_hash: str, student_id: str, expires_at: datetime) -> None:
        try:
            await self.database().password_resets.insert_one(
                {"_id": token_hash, "student_id": student_id, "expires_at": expires_at}
            )
        except PyMongoError as exc:
            raise ApplicationError() from exc

    async def consume_reset(self, token_hash: str) -> str | None:
        try:
            # Deleting while reading makes each link work once, even for two parallel requests.
            value = await self.database().password_resets.find_one_and_delete(
                {"_id": token_hash, "expires_at": {"$gt": datetime.now(UTC)}}
            )
            return str(value["student_id"]) if value else None
        except PyMongoError as exc:
            raise ApplicationError() from exc

    async def profile(self, student_id: str) -> StudentProfile | None:
        try:
            value = await self.database().student_profiles.find_one(
                {"student_id": student_id}, {"_id": 0, "resume_sequence": 0}
            )
            return StudentProfile.model_validate(value) if value else None
        except PyMongoError as exc:
            raise ApplicationError() from exc

    async def update_profile(
        self, student_id: str, display_name: str | None, target_role_id: str | None
    ) -> StudentProfile | None:
        changes: dict[str, object] = {"updated_at": datetime.now(UTC)}
        if display_name is not None:
            changes["display_name"] = display_name
        if target_role_id is not None:
            changes["target_role_id"] = target_role_id
        try:
            update: dict[str, Any] = {"$set": changes, "$inc": {"version": 1}}
            if target_role_id is not None:
                update["$addToSet"] = {"interested_role_ids": target_role_id}
            value = await self.database().student_profiles.find_one_and_update(
                {"student_id": student_id},
                update,
                projection={"_id": 0, "resume_sequence": 0},
                return_document=ReturnDocument.AFTER,
            )
            return StudentProfile.model_validate(value) if value else None
        except PyMongoError as exc:
            raise ApplicationError() from exc

    async def complete_onboarding(
        self,
        student_id: str,
        role_ids: list[str],
        primary_role_id: str,
        avatar_data_url: str | None,
    ) -> StudentProfile | None:
        try:
            value = await self.database().student_profiles.find_one_and_update(
                {"student_id": student_id},
                {
                    "$set": {
                        "interested_role_ids": role_ids,
                        "target_role_id": primary_role_id,
                        "avatar_data_url": avatar_data_url,
                        "onboarding_completed": True,
                        "updated_at": datetime.now(UTC),
                    },
                    "$inc": {"version": 1},
                },
                projection={"_id": 0, "resume_sequence": 0},
                return_document=ReturnDocument.AFTER,
            )
            return StudentProfile.model_validate(value) if value else None
        except PyMongoError as exc:
            raise ApplicationError() from exc

    async def next_resume_version(self, student_id: str) -> int:
        try:
            value = await self.database().student_profiles.find_one_and_update(
                {"student_id": student_id},
                {"$inc": {"resume_sequence": 1}},
                projection={"resume_sequence": 1},
                return_document=ReturnDocument.AFTER,
            )
            if not value:
                raise ApplicationError("PROFILE_NOT_FOUND")
            return int(value["resume_sequence"])
        except PyMongoError as exc:
            raise ApplicationError() from exc

    async def resume_by_hash(self, student_id: str, content_hash: str) -> ResumeRecord | None:
        try:
            value = await self.database().resumes.find_one(
                {
                    "student_id": student_id,
                    "content_hash": content_hash,
                    "status": {"$ne": "DELETED"},
                },
                {"_id": 0},
            )
            return ResumeRecord.model_validate(value) if value else None
        except PyMongoError as exc:
            raise ApplicationError() from exc

    async def create_resume(self, resume: ResumeRecord) -> None:
        try:
            await self.database().resumes.insert_one(resume.model_dump(mode="python"))
        except DuplicateKeyError as exc:
            raise ApplicationError("DUPLICATE_RESUME") from exc
        except PyMongoError as exc:
            raise ApplicationError() from exc

    async def update_resume_status(self, student_id: str, resume_id: str, status: str) -> None:
        try:
            result = await self.database().resumes.update_one(
                {"student_id": student_id, "resume_id": resume_id, "status": {"$ne": "DELETED"}},
                {"$set": {"status": status, "updated_at": datetime.now(UTC)}},
            )
            if not result.matched_count:
                raise ApplicationError("RESUME_NOT_FOUND")
        except PyMongoError as exc:
            raise ApplicationError() from exc

    async def activate_resume(self, student_id: str, resume_id: str) -> None:
        try:
            # Activate first: an interruption leaves two active resumes (the newest wins),
            # never none.
            result = await self.database().resumes.update_one(
                {"student_id": student_id, "resume_id": resume_id, "status": {"$ne": "DELETED"}},
                {"$set": {"active": True}},
            )
            if not result.matched_count:
                raise ApplicationError("RESUME_NOT_FOUND")
            await self.database().resumes.update_many(
                {"student_id": student_id, "resume_id": {"$ne": resume_id}, "active": True},
                {"$set": {"active": False}},
            )
        except PyMongoError as exc:
            raise ApplicationError() from exc

    async def resumes(self, student_id: str, limit: int) -> list[ResumeRecord]:
        try:
            cursor = (
                self.database()
                .resumes.find({"student_id": student_id, "status": {"$ne": "DELETED"}}, {"_id": 0})
                .sort("version", DESCENDING)
                .limit(limit)
            )
            return [ResumeRecord.model_validate(value) async for value in cursor]
        except PyMongoError as exc:
            raise ApplicationError() from exc

    async def resume(self, student_id: str, resume_id: str) -> ResumeRecord | None:
        try:
            value = await self.database().resumes.find_one(
                {"student_id": student_id, "resume_id": resume_id, "status": {"$ne": "DELETED"}},
                {"_id": 0},
            )
            return ResumeRecord.model_validate(value) if value else None
        except PyMongoError as exc:
            raise ApplicationError() from exc

    async def save_processing(self, run: ProcessingRun) -> None:
        try:
            await self.database().resume_processing_runs.replace_one(
                {"processing_id": run.processing_id}, run.model_dump(mode="python"), upsert=True
            )
        except PyMongoError as exc:
            raise ApplicationError() from exc

    async def save_evidence(self, values: list[SkillEvidence]) -> None:
        try:
            for value in values:
                await self.database().skill_evidence.update_one(
                    {"evidence_id": value.evidence_id},
                    {"$setOnInsert": value.model_dump(mode="python")},
                    upsert=True,
                )
        except PyMongoError as exc:
            raise ApplicationError() from exc

    async def evidence(self, student_id: str, resume_id: str | None = None) -> list[SkillEvidence]:
        query: dict[str, object] = {"student_id": student_id}
        if resume_id is not None:
            query["resume_id"] = resume_id
        try:
            cursor = (
                self.database()
                .skill_evidence.find(query, {"_id": 0})
                .sort([("created_at", ASCENDING), ("evidence_id", ASCENDING)])
            )
            return [SkillEvidence.model_validate(value) async for value in cursor]
        except PyMongoError as exc:
            raise ApplicationError() from exc

    async def evidence_item(self, student_id: str, evidence_id: str) -> SkillEvidence | None:
        try:
            value = await self.database().skill_evidence.find_one(
                {"student_id": student_id, "evidence_id": evidence_id}, {"_id": 0}
            )
            return SkillEvidence.model_validate(value) if value else None
        except PyMongoError as exc:
            raise ApplicationError() from exc

    async def decide_evidence(
        self,
        student_id: str,
        evidence_id: str,
        status: str,
        skill_id: str | None,
        skill_name: str | None,
    ) -> SkillEvidence | None:
        changes: dict[str, object] = {
            "verification_status": status,
            "updated_at": datetime.now(UTC),
        }
        if skill_id is not None:
            changes.update(
                {"skill_id": skill_id, "skill_name": skill_name, "normalization_status": "EXACT"}
            )
        try:
            value = await self.database().skill_evidence.find_one_and_update(
                {"student_id": student_id, "evidence_id": evidence_id},
                {"$set": changes},
                projection={"_id": 0},
                return_document=ReturnDocument.AFTER,
            )
            return SkillEvidence.model_validate(value) if value else None
        except PyMongoError as exc:
            raise ApplicationError() from exc

    async def save_gap(self, run: GapAnalysisRun) -> None:
        try:
            await self.database().gap_analysis_runs.insert_one(run.model_dump(mode="python"))
        except PyMongoError as exc:
            raise ApplicationError() from exc

    async def gap(self, student_id: str, run_id: str) -> GapAnalysisRun | None:
        try:
            value = await self.database().gap_analysis_runs.find_one(
                {"student_id": student_id, "run_id": run_id}, {"_id": 0}
            )
            return GapAnalysisRun.model_validate(value) if value else None
        except PyMongoError as exc:
            raise ApplicationError() from exc

    async def tombstone_resume(self, student_id: str, resume_id: str) -> bool:
        """Hide the resume at once and free its hash so the same file can be uploaded again."""
        try:
            result = await self.database().resumes.update_one(
                {"student_id": student_id, "resume_id": resume_id, "status": {"$ne": "DELETED"}},
                {
                    "$set": {
                        "status": "DELETED",
                        "active": False,
                        "purged": False,
                        "content_hash": f"deleted:{resume_id}",
                        "updated_at": datetime.now(UTC),
                    }
                },
            )
            return bool(result.matched_count)
        except PyMongoError as exc:
            raise ApplicationError() from exc

    async def unpurged_resumes(self, limit: int) -> list[DeletedResume]:
        try:
            cursor = (
                self.database()
                .resumes.find({"status": "DELETED", "purged": {"$ne": True}})
                .limit(limit)
            )
            return [
                DeletedResume(value["student_id"], value["resume_id"], value["storage_key"])
                async for value in cursor
            ]
        except PyMongoError as exc:
            raise ApplicationError() from exc

    async def purge_resume_data(self, student_id: str, resume_id: str) -> None:
        owned = {"student_id": student_id, "resume_id": resume_id}
        try:
            await self.database().resume_processing_runs.delete_many(owned)
            await self.database().skill_evidence.delete_many(owned)
            # Unfinished interviews hold an excerpt of the resume.
            await self.database().interview_sessions.update_many(
                {**owned, "context": {"$ne": None}},
                {"$set": {"context": None}, "$inc": {"version": 1}},
            )
        except PyMongoError as exc:
            raise ApplicationError() from exc

    async def mark_purged(self, student_id: str, resume_id: str) -> None:
        try:
            await self.database().resumes.update_one(
                {"student_id": student_id, "resume_id": resume_id, "status": "DELETED"},
                {"$set": {"purged": True, "original_filename": "deleted"}},
            )
        except PyMongoError as exc:
            raise ApplicationError() from exc
