"""Company guides: what public web pages report about one company's interviews."""

import asyncio
import hashlib
import re
from dataclasses import asdict
from datetime import UTC, datetime, timedelta
from typing import Any, Literal
from urllib.parse import urlsplit
from uuid import uuid4

from pydantic import BaseModel

from app.application.jobs import JobQueue
from app.core.errors import ApplicationError
from app.core.metrics import metrics
from app.modules.company.extract import (
    AI,
    DSA,
    FoundQuestion,
    Kind,
    WebPage,
    kind_of,
    mentions,
    questions_in,
    rounds,
    topics,
    topics_of,
)
from app.modules.company.repository import CompanyGuideRepository
from app.modules.company.search import FINAL, WebSearch
from app.modules.company.tidy import merge, other_company
from app.modules.interview.sessions import InterviewSessions
from app.modules.student.security import AttemptLimiter
from app.modules.student.service import StudentService

COMPANY_JOB = "company_guide"
NEW_SEARCHES_PER_DAY = 10
# Increase it when the rules in extract.py improve, so saved guides are not used any more.
RULES_VERSION = 3
FRESH = timedelta(days=90)
FRESH_INCOMPLETE = timedelta(days=1)  # Some of the searches failed.
STORED = timedelta(days=365)  # An old guide is still shown when a new search is not possible.
AGAIN_AFTER = timedelta(days=7)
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
    topics: list[str] = []
    full_text: str | None = None
    also: list[str] = []  # Other pages that report the same question.
    names: str | None = None  # Another company in the question, so it was probably asked there.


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
    practised: list[str] = []  # Questions this student answered in an interview.
    answers: bool = False  # Hints and answers can be asked for.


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
                text=item.text,
                kind=item.kind,
                url=item.url,
                published=dates[item.url],
                full_text=item.full_text,
                also=list(item.also),
            )
            for item in merge(questions_in(page, company) for page in read)
        ],
        sources=[Source(title=page.title, url=page.url) for page in read],
        more=[Source(title=page.title, url=page.url) for page in about if _link_only(page)][
            :MAX_LINKS
        ],
    )


def _tidied(company: str, saved: list[ReportedQuestion]) -> list[ReportedQuestion]:
    dates = {question.url: question.published for question in saved}
    found = [
        FoundQuestion(q.text, kind_of(q.text), q.url, q.full_text, tuple(q.also)) for q in saved
    ]
    return [
        ReportedQuestion(
            text=item.text,
            kind=item.kind,
            url=item.url,
            published=dates[item.url],
            topics=topics_of(item.text, item.kind),
            full_text=item.full_text,
            also=list(item.also),
            names=other_company(item.text, company),
        )
        for item in merge([found])
    ]


class CompanyService:
    def __init__(
        self,
        student: StudentService,
        repository: CompanyGuideRepository,
        queue: JobQueue,
        web: WebSearch | None,
        sessions: InterviewSessions,
        searches_per_month: int,
    ) -> None:
        self.student = student
        self.repository = repository
        self.queue = queue
        self.web = web
        self.sessions = sessions
        self.searches_per_month = searches_per_month
        self.limiter = AttemptLimiter(student.auth.store, window_minutes=24 * 60)

    @staticmethod
    def _replaceable(record: dict[str, Any], again: bool) -> bool:
        if record["status"] != "ready":
            return bool(record["status"] == "failed")
        now = datetime.now(UTC)
        fresh_until: datetime = record.get("fresh_until") or record["expires_at"]
        return fresh_until <= now or (again and record["searched_at"] <= now - AGAIN_AFTER)

    async def request(self, student_id: str, company: str, again: bool = False) -> CompanyGuide:
        profile = await self.student.profile(student_id)
        role = await self.student.knowledge.entity(profile.target_role_id or "", "Role")
        if role is None:
            raise ApplicationError("TARGET_ROLE_NOT_FOUND")
        name = short_name(company)
        guide_id = hashlib.sha256(
            f"{RULES_VERSION}:{role.id}:{name.casefold()}".encode()
        ).hexdigest()[:32]
        record = await self.repository.get(guide_id)
        if record is None or self._replaceable(record, again):
            old = record if record and record.get("findings") else None
            try:
                if self.web is None:
                    raise ApplicationError("COMPANY_SEARCH_NOT_CONFIGURED")
                await self.limiter.check("company_search", student_id, NEW_SEARCHES_PER_DAY)
            except ApplicationError:
                if old is None or again:
                    raise
                return await self._public(student_id, old)
            now = datetime.now(UTC)
            started: dict[str, Any] = {
                "_id": guide_id,
                "request_id": uuid4().hex,
                "company": name,
                "role_name": role.name,
                "status": "queued",
                "expires_at": now + QUEUED_FOR,
                "pages_since": now if again else now - FRESH,
            }
            if old:
                started |= {"findings": old["findings"], "searched_at": old["searched_at"]}
            if await self.repository.start(started, old["request_id"] if old else None):
                record = started
            else:
                record = await self.repository.get(guide_id) or started
        if record["status"] == "queued":
            # Safe to repeat, and repairs a guide whose job could not be queued before.
            payload = {"guide_id": guide_id, "request_id": record["request_id"]}
            await self.queue.enqueue(COMPANY_JOB, record["request_id"], payload)
        return await self._public(student_id, record)

    async def get(self, student_id: str, guide_id: str) -> CompanyGuide:
        record = await self.repository.get(guide_id)
        if record is None:
            raise ApplicationError("COMPANY_GUIDE_NOT_FOUND")
        return await self._public(student_id, record)

    async def question(self, guide_id: str, text: str) -> ReportedQuestion:
        record = await self.repository.get(guide_id)
        for question in ((record or {}).get("findings") or {}).get("questions", []):
            if question["text"] == text:
                return ReportedQuestion(**{**question, "kind": kind_of(text)})
        raise ApplicationError("COMPANY_GUIDE_NOT_FOUND")

    async def _public(self, student_id: str, record: dict[str, Any]) -> CompanyGuide:
        guide = CompanyGuide(guide_id=record["_id"], **record)
        if guide.findings:
            # Worked out here and not saved, so better rules need no new search.
            guide.findings.questions = _tidied(guide.company, guide.findings.questions)
            sessions = await self.sessions.recent(student_id)
            answered = {turn["question"] for session in sessions for turn in session["turns"]}
            guide.practised = [q.text for q in guide.findings.questions if q.text in answered]
        return guide

    async def _search(self, web: WebSearch, query: str, since: datetime) -> list[WebPage]:
        """The same words are searched once, whichever role or student needs them."""
        search_id = hashlib.sha256(query.casefold().encode()).hexdigest()
        saved = await self.repository.pages(search_id, since)
        if saved is not None:
            return [WebPage(**page) for page in saved]
        now = datetime.now(UTC)
        if await self.repository.spend(f"{now:%Y-%m}") > self.searches_per_month:
            raise ApplicationError("COMPANY_SEARCH_LIMIT")
        metrics.count("careerpilot_company_searches_total")
        found = await asyncio.to_thread(web.search, query)
        await self.repository.save_pages(
            {
                "_id": search_id,
                "searched_at": now,
                "expires_at": now + FRESH,
                "pages": [asdict(page) for page in found],
            }
        )
        return found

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
                self._search(self.web, query, record["pages_since"])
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
            "error": None,
            "searched_at": now,
            "fresh_until": now + (FRESH_INCOMPLETE if problems else FRESH),
            "expires_at": now + STORED,
            "findings": found.model_dump(),
        }
        await self.repository.finish(record["_id"], record["request_id"], changes)

    async def failed(self, payload: dict[str, Any], error: str) -> None:
        changes: dict[str, Any] = {"status": "failed", "error": error}
        record = await self.repository.get(payload["guide_id"])
        if record and record.get("findings"):  # The older results are still worth showing.
            now = datetime.now(UTC)
            changes |= {
                "status": "ready",
                "fresh_until": now + FRESH_INCOMPLETE,
                "expires_at": now + STORED,
            }
        await self.repository.finish(payload["guide_id"], payload["request_id"], changes)
