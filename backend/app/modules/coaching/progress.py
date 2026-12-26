"""What a student has done so far, read from their own records. Nothing here is estimated."""

from collections.abc import Iterable
from datetime import datetime
from typing import Any, Literal

from pydantic import BaseModel

from app.modules.interview.structured import InterviewType
from app.modules.student.models import ResumeRecord, SkillEvidence

MAX_ACTIVITY = 20


class RoundScore(BaseModel):
    key: str
    label: str
    score: int


class PractisedInterview(BaseModel):
    session_id: str
    interview_type: InterviewType
    role_name: str
    held_at: datetime
    answers: int
    percent: int | None  # The checklist estimate, or None when it was not scored.
    rounds: list[RoundScore]


class Activity(BaseModel):
    kind: Literal["INTERVIEW", "RESUME", "SKILL", "BOOKMARK"]
    subject: str
    at: datetime


class Progress(BaseModel):
    interviews: list[PractisedInterview]  # Newest first, at most the latest 50.
    activity: list[Activity]


def practised(sessions: Iterable[dict[str, Any]]) -> list[PractisedInterview]:
    found = []
    for session in sessions:
        if not session["turns"]:
            continue
        result = (session.get("feedback") or {}).get("result") or {}
        found.append(
            PractisedInterview(
                session_id=session["session_id"],
                interview_type=session.get("interview_type", "full"),
                role_name=session["role_name"],
                held_at=session["created_at"],
                answers=len(session["turns"]),
                percent=(result.get("readiness") or {}).get("overall_percent"),
                rounds=[
                    RoundScore(key=item["key"], label=item["label"], score=item["score"])
                    for item in result.get("categories", [])
                    if item["score"] is not None
                ],
            )
        )
    return sorted(found, key=lambda item: item.held_at, reverse=True)


def recent_activity(
    interviews: Iterable[PractisedInterview],
    resumes: Iterable[ResumeRecord],
    evidence: Iterable[SkillEvidence],
    bookmarks: dict[str, datetime],
    resource_names: dict[str, str],
) -> list[Activity]:
    found = [
        *(
            Activity(kind="INTERVIEW", subject=item.interview_type, at=item.held_at)
            for item in interviews
        ),
        *(
            Activity(kind="RESUME", subject=item.original_filename, at=item.uploaded_at)
            for item in resumes
        ),
        *(
            Activity(kind="SKILL", subject=item.skill_name, at=item.updated_at)
            for item in evidence
            if item.verification_status == "CONFIRMED" and item.skill_name
        ),
        *(
            Activity(kind="BOOKMARK", subject=resource_names[key], at=at)
            for key, at in bookmarks.items()
            if key in resource_names
        ),
    ]
    return sorted(found, key=lambda item: item.at, reverse=True)[:MAX_ACTIVITY]
