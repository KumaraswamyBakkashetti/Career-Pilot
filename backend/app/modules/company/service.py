"""Company guides: what public web pages report about one company's interviews."""

import asyncio
import hashlib
import re
from datetime import UTC, datetime, timedelta
from typing import Any, Literal
from urllib.parse import urlsplit
from uuid import uuid4

from pydantic import BaseModel

from app.application.jobs import JobQueue
from app.core.errors import ApplicationError
from app.modules.company.extract import (
    AI,
    DSA,
    Kind,
    WebPage,
    mentions,
    merge,
    questions_in,
    rounds,
    topics,
)
from app.modules.company.repository import CompanyGuideRepository
from app.modules.company.search import FINAL, WebSearch
from app.modules.student.security import AttemptLimiter
from app.modules.student.service import StudentService

COMPANY_JOB = "company_guide"
NEW_SEARCHES_PER_DAY = 10
# Increase it when the rules in extract.py improve, so saved guides are not used any more.
RULES_VERSION = 2
KEPT = timedelta(days=30)
KEPT_INCOMPLETE = timedelta(days=1)  # Some of the searches failed.
QUEUED_FOR = timedelta(hours=1)
MIN_MENTIONS = 3
MAX_LINKS = 8
# These sites are only linked: their questions are for members or may not be copied.
LINK_ONLY = {
    "ambitionbox",
    "glassdoor",
    "indeed",
    "leetcode",
    "linkedin",
    "quora",
    "reddit",
    "scribd",
    "teamblind",
    "youtube",
}
ON_TOPIC = re.compile(r"interview|question|placement|prepar|coding|round", re.I)
LEGAL_FORM = re.compile(
    r"(?:[\s,]+(?:private|pvt|public|limited|ltd|llc|llp|plc|inc|corp|corporation|gmbh)\.?)+$", re.I
)


class Mentioned(BaseModel):
    name: str
    pages: int


class ReportedQuestion(BaseModel):
    text: str
    kind: Kind
    url: str
    published: str | None


class Source(BaseModel):
    title: str
    url: str


class Findings(BaseModel):
    rounds: list[Mentioned]
    dsa: list[Mentioned]
    ai: list[Mentioned]
    questions: list[ReportedQuestion]
    sources: list[Source]
    more: list[Source]  # Pages that are linked and were not read.


class CompanyGuide(BaseModel):
    guide_id: str
    company: str
    role_name: str
    status: Literal["queued", "ready", "failed"]
    error: str | None = None
    searched_at: datetime | None = None
    findings: Findings | None = None


def short_name(company: str) -> str:
    """Pages write "Zoho", not "Zoho Corporation Pvt. Ltd."."""
    name = " ".join(company.split())
    return LEGAL_FORM.sub("", name) or name


def queries(company: str, role: str) -> tuple[str, ...]:
    return (
        f"{company} {role} interview questions",
        f"{company} coding interview questions data structures algorithms",
        f"{company} machine learning AI interview questions",
        f"{company} {role} interview experience process rounds",
    )


def _about(company: str, page: WebPage) -> bool:
    heading = f"{page.title} {re.sub(r'[^a-zA-Z0-9]+', ' ', page.url)}"
    if not ON_TOPIC.search(heading):
        return False  # Usually a job advert.
    return bool(mentions(company, heading)) or mentions(company, page.text) >= MIN_MENTIONS


def _link_only(page: WebPage) -> bool:
    return not LINK_ONLY.isdisjoint((urlsplit(page.url).hostname or "").split("."))


def findings(company: str, results: list[WebPage]) -> Findings:
    unique = {page.url.split("#")[0].rstrip("/"): page for page in reversed(results)}
    about = [page for page in reversed(unique.values()) if _about(company, page)]
    read = [page for page in about if not _link_only(page)]
    dates = {page.url: page.published for page in read}
    return Findings(
        rounds=[Mentioned(name=item.name, pages=item.pages) for item in rounds(read)],
        dsa=[Mentioned(name=item.name, pages=item.pages) for item in topics(DSA, read)],
        ai=[Mentioned(name=item.name, pages=item.pages) for item in topics(AI, read)],
        questions=[
            ReportedQuestion(
                text=item.text, kind=item.kind, url=item.url, published=dates[item.url]
            )
            for item in merge(questions_in(page, company) for page in read)
        ],
        sources=[Source(title=page.title, url=page.url) for page in read],
        more=[Source(title=page.title, url=page.url) for page in about if _link_only(page)][
            :MAX_LINKS
        ],
    )


class CompanyService:
    def __init__(
        self,
        student: StudentService,
        repository: CompanyGuideRepository,
        queue: JobQueue,
        web: WebSearch | None,
    ) -> None:
        self.student = student
        self.repository = repository
        self.queue = queue
        self.web = web
        self.limiter = AttemptLimiter(student.auth.store, window_minutes=24 * 60)

    async def request(self, student_id: str, company: str) -> CompanyGuide:
        profile = await self.student.profile(student_id)
        role = await self.student.knowledge.entity(profile.target_role_id or "", "Role")
        if role is None:
            raise ApplicationError("TARGET_ROLE_NOT_FOUND")
        name = short_name(company)
        guide_id = hashlib.sha256(
            f"{RULES_VERSION}:{role.id}:{name.casefold()}".encode()
        ).hexdigest()[:32]
        record = await self.repository.get(guide_id)
        if record is None or record["status"] == "failed":
            if self.web is None:
                raise ApplicationError("COMPANY_SEARCH_NOT_CONFIGURED")
            await self.limiter.check("company_search", student_id, NEW_SEARCHES_PER_DAY)
            started: dict[str, Any] = {
                "_id": guide_id,
                "request_id": uuid4().hex,
                "company": name,
                "role_name": role.name,
                "status": "queued",
                "expires_at": datetime.now(UTC) + QUEUED_FOR,
            }
            if await self.repository.start(started):
                record = started
            else:
                record = await self.repository.get(guide_id) or started
        if record["status"] == "queued":
            # Safe to repeat, and repairs a guide whose job could not be queued before.
            payload = {"guide_id": guide_id, "request_id": record["request_id"]}
            await self.queue.enqueue(COMPANY_JOB, record["request_id"], payload)
        return self._public(record)

    async def get(self, guide_id: str) -> CompanyGuide:
        record = await self.repository.get(guide_id)
        if record is None:
            raise ApplicationError("COMPANY_GUIDE_NOT_FOUND")
        return self._public(record)

    @staticmethod
    def _public(record: dict[str, Any]) -> CompanyGuide:
        return CompanyGuide(guide_id=record["_id"], **record)

    async def run(self, payload: dict[str, Any]) -> None:
        record = await self.repository.get(payload["guide_id"])
        if (
            record is None
            or record["request_id"] != payload["request_id"]
            or record["status"] != "queued"
        ):
            return
        if self.web is None:
            await self.failed(payload, "COMPANY_SEARCH_NOT_CONFIGURED")
            return
        company = record["company"]
        answers = await asyncio.gather(
            *(
                asyncio.to_thread(self.web.search, query)
                for query in queries(company, record["role_name"])
            ),
            return_exceptions=True,
        )
        problems = [answer for answer in answers if isinstance(answer, BaseException)]
        if len(problems) == len(answers):
            problem = problems[0]
            if isinstance(problem, ApplicationError) and problem.code in FINAL.values():
                await self.failed(payload, problem.code)
                return
            raise problem
        pages = [page for answer in answers if isinstance(answer, list) for page in answer]
        found = await asyncio.to_thread(findings, company, pages)
        now = datetime.now(UTC)
        changes = {
            "status": "ready",
            "searched_at": now,
            "expires_at": now + (KEPT_INCOMPLETE if problems else KEPT),
            "findings": found.model_dump(),
        }
        await self.repository.finish(record["_id"], record["request_id"], changes)

    async def failed(self, payload: dict[str, Any], error: str) -> None:
        await self.repository.finish(
            payload["guide_id"], payload["request_id"], {"status": "failed", "error": error}
        )
