"""What the student sees between interviews: plan, progress, learning resources and advice."""

import asyncio
from collections.abc import Iterable
from datetime import UTC, datetime
from typing import Any

from pydantic import BaseModel

from app.core.errors import ApplicationError
from app.modules.coaching.assistant import advise
from app.modules.coaching.priority import RULE_VERSION, Observation, RankedSkill, rank
from app.modules.coaching.progress import Progress, practised, recent_activity
from app.modules.coaching.repository import BookmarkRepository
from app.modules.interview.runtime import InterviewRuntime
from app.modules.knowledge.models import Entity, Kind
from app.modules.student.service import StudentService

NEXT_ACTIONS = 3
RESOURCES_PER_SKILL = 2
MAX_RESOURCES = 100
RESULTS_PER_KIND = 5
SEARCHED: tuple[Kind, ...] = ("Role", "Skill", "Resource")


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


class LibraryResource(BaseModel):
    resource_id: str
    name: str
    url: str
    skills: list[str]
    saved: bool


class SearchResult(BaseModel):
    id: str
    kind: str
    name: str
    url: str | None


class CoachingService:
    def __init__(
        self, student: StudentService, interviews: InterviewRuntime, bookmarks: BookmarkRepository
    ) -> None:
        self.student = student
        self.interviews = interviews
        self.sessions = interviews.sessions
        self.bookmarks = bookmarks

    async def plan(self, student_id: str) -> PracticePlan:
        comparison, scored = await asyncio.gather(
            self.student.compare(student_id), self.sessions.scored(student_id)
        )
        ranked = rank(comparison.items, collect_evidence(scored), datetime.now(UTC))
        resources = await asyncio.gather(*(self._resources(item.skill_id) for item in ranked))
        return PracticePlan(
            role_id=comparison.target_role_id,
            rule_version=RULE_VERSION,
            knowledge_dataset_version=comparison.knowledge_dataset_version,
            items=[
                PlannedSkill(**item.model_dump(), resources=found)
                for item, found in zip(ranked, resources, strict=True)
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

    async def _all_resources(self) -> list[Entity]:
        page = await self.student.knowledge.list_entities("Resource", "", MAX_RESOURCES, 0)
        return page.items

    async def library(self, student_id: str) -> list[LibraryResource]:
        resources, saved = await asyncio.gather(
            self._all_resources(), self.bookmarks.saved(student_id)
        )
        taught = await asyncio.gather(
            *(
                self.student.knowledge.related(item.id, "Resource", "TEACHES_SKILL", False, 50, 0)
                for item in resources
            )
        )
        return [
            LibraryResource(
                resource_id=item.id,
                name=item.name,
                url=str(item.url),
                skills=[skill.entity.name for skill in (page.items if page else [])],
                saved=item.id in saved,
            )
            for item, page in zip(resources, taught, strict=True)
        ]

    async def bookmark(self, student_id: str, resource_id: str, saved: bool) -> None:
        if not saved:
            await self.bookmarks.remove(student_id, resource_id)
        elif await self.student.knowledge.entity(resource_id, "Resource") is None:
            raise ApplicationError("KNOWLEDGE_NOT_FOUND")
        else:
            await self.bookmarks.save(student_id, resource_id)

    async def progress(self, student_id: str) -> Progress:
        sessions, resumes, evidence, saved = await asyncio.gather(
            self.sessions.recent(student_id),
            self.student.repository.resumes(student_id, 50),
            self.student.repository.evidence(student_id),
            self.bookmarks.saved(student_id),
        )
        # Career knowledge is only needed to name bookmarks, so progress works without it.
        names = {item.id: item.name for item in await self._all_resources()} if saved else {}
        interviews = practised(sessions)
        return Progress(
            interviews=interviews,
            activity=recent_activity(interviews, resumes, evidence, saved, names),
        )

    async def search(self, query: str) -> list[SearchResult]:
        pages = await asyncio.gather(
            *(
                self.student.knowledge.list_entities(kind, query, RESULTS_PER_KIND, 0)
                for kind in SEARCHED
            )
        )
        return [
            SearchResult(
                id=item.id,
                kind=item.kind,
                name=item.name,
                url=str(item.url) if item.url else None,
            )
            for page in pages
            for item in page.items
        ]

    async def advise(self, student_id: str, question: str) -> str:
        if not self.interviews.enabled:
            raise ApplicationError("INTERVIEW_UNAVAILABLE")
        plan, role = await asyncio.gather(self.plan(student_id), self._role_name(student_id))
        facts = {
            "target_role": role,
            "skills_most_useful_first": [
                {
                    "skill": item.skill_name,
                    "importance": item.importance,
                    "state": item.state,
                    "missing_in_last_answer": item.observations[0].missing
                    if item.observations
                    else [],
                    "resources": [resource.name for resource in item.resources],
                }
                for item in plan.items
            ],
        }
        return await self.interviews.llm_pool.run(advise, question, facts, self.interviews.model)

    async def _role_name(self, student_id: str) -> str:
        profile = await self.student.profile(student_id)
        role = await self.student.knowledge.entity(profile.target_role_id or "", "Role")
        return role.name if role else ""
