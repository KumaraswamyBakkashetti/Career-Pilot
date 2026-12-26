"""The practice plan: interview results change what the student is told to practise next."""

import asyncio
from collections.abc import Iterable
from datetime import UTC, datetime
from typing import Any

from pydantic import BaseModel

from app.modules.coaching.priority import RULE_VERSION, Observation, RankedSkill, rank
from app.modules.interview.sessions import InterviewSessions
from app.modules.student.service import StudentService

NEXT_ACTIONS = 3
RESOURCES_PER_SKILL = 2


class LearningResource(BaseModel):
    name: str
    url: str


class PlannedSkill(RankedSkill):
    resources: list[LearningResource] = []


class PracticePlan(BaseModel):
    role_id: str
    rule_version: str
    knowledge_dataset_version: str
    items: list[PlannedSkill]


def collect_evidence(sessions: Iterable[dict[str, Any]]) -> dict[str, list[Observation]]:
    """Read evidence from the scored interviews themselves.

    There is no second copy, so correcting an answer or deleting an interview also
    removes the evidence that came from it.
    """
    found: dict[str, list[Observation]] = {}
    for session in sessions:
        skill_id = next((t["skill_id"] for t in session["turns"] if t.get("skill_id")), None)
        categories = ((session.get("feedback") or {}).get("result") or {}).get("categories", [])
        checks = next((c.get("checks") for c in categories if c["key"] == "technical"), None)
        if not skill_id or not checks:
            continue
        found.setdefault(skill_id, []).append(
            Observation(
                session_id=session["session_id"],
                observed_at=session["created_at"],
                met=sum(check["met"] for check in checks),
                total=len(checks),
                missing=[check["label"] for check in checks if not check["met"]],
            )
        )
    return found


class CoachingService:
    def __init__(self, student: StudentService, sessions: InterviewSessions) -> None:
        self.student = student
        self.sessions = sessions

    async def plan(self, student_id: str) -> PracticePlan:
        comparison, scored = await asyncio.gather(
            self.student.compare(student_id), self.sessions.scored(student_id)
        )
        ranked = rank(comparison.items, collect_evidence(scored), datetime.now(UTC))
        resources = await asyncio.gather(
            *(self._resources(item.skill_id) for item in ranked[:NEXT_ACTIONS])
        )
        return PracticePlan(
            role_id=comparison.target_role_id,
            rule_version=RULE_VERSION,
            knowledge_dataset_version=comparison.knowledge_dataset_version,
            items=[
                PlannedSkill(
                    **item.model_dump(),
                    resources=resources[index] if index < len(resources) else [],
                )
                for index, item in enumerate(ranked)
            ],
        )

    async def _resources(self, skill_id: str) -> list[LearningResource]:
        page = await self.student.knowledge.related(
            skill_id, "Skill", "TEACHES_SKILL", True, RESOURCES_PER_SKILL, 0
        )
        return [
            LearningResource(name=item.entity.name, url=str(item.entity.url))
            for item in (page.items if page else [])
        ]
