"""Company search: only what a page really says is shown, and searches are not wasted."""

import asyncio
import json
from collections.abc import Iterator
from copy import deepcopy
from datetime import UTC, datetime, timedelta
from http.server import BaseHTTPRequestHandler, HTTPServer
from threading import Thread
from types import SimpleNamespace
from typing import Any
from unittest.mock import AsyncMock

import pytest

from app.core.errors import ApplicationError
from app.modules.company.extract import WebPage, kind_of, questions_in
from app.modules.company.search import WebSearch
from app.modules.company.service import NEW_SEARCHES_PER_DAY, findings, short_name
from app.modules.student.security import AttemptLimiter, MemorySecurityStore
from tests.test_interview_history import BASE, OTHER, START, Harness, api  # noqa: F401

PATH = "/api/v1/coaching/companies"
PAGE = """# Northwind interview questions

Northwind has an online test, a technical interview and an HR round.

## 1. Given an array of integers, find two numbers that add up to a target.
Use a hash table. Do you see why this works?
## 2. What is a deadlock?
## 3. Please tell me about yourself.
## 4. How would you deal with overfitting?
## 5. Design a stack that returns its minimum in constant time.
## What is the salary at Northwind?
## How many rounds are there?
## What is Northwind Ninja?
## Why do you want to join Northwind?
"""


def page(url: str = "https://prep.example/northwind", text: str = PAGE, title: str = "") -> WebPage:
    return WebPage(title or "Northwind interview", url, text, "2026-03-01")


def test_only_questions_an_interviewer_asks_are_taken_word_for_word() -> None:
    found = questions_in(page(), "Northwind")
    assert [(item.kind, item.text) for item in found] == [
        ("dsa", "Given an array of integers, find two numbers that add up to a target."),
        ("technical", "What is a deadlock?"),
        ("behavioral", "Tell me about yourself."),
        ("ai", "How would you deal with overfitting?"),
        ("dsa", "Design a stack that returns its minimum in constant time."),
        ("behavioral", "Why do you want to join Northwind?"),
    ]
    assert kind_of("Design a URL shortener.") == "system_design"
    assert kind_of("What do you know about SLIP?") == "other"


def test_clutter_from_real_pages_is_removed() -> None:
    lines = (
        "- [Tell me about a time you made a mistake. Has video answer](https://a.example/1)"
        "![](https://a.example/logo.png)+3215 days ago118 answers",
        r"* Design a payment webhook processor— system\_design— medium",
        "- How would you keep one large customer's queries from slowing down the others?",
        "3.1.5 **How would you repair a nightly data pipeline?**",
        "Q2: What is a mutex?",
        "- Is it coding only?",
        "- Did you know?",
        "- Where is Cloudflare located?",
        "- Is there a take-home task?",
        "- Explaining space and time trade-offs",
        "- Explain the time and space complexity of your solution",
    )
    found = questions_in(page(text="\n".join(lines)), "Northwind")
    assert [(item.kind, item.text) for item in found] == [
        ("behavioral", "Tell me about a time you made a mistake."),
        ("system_design", "Design a payment webhook processor"),
        (
            "technical",
            "How would you keep one large customer's queries from slowing down the others?",
        ),
        ("other", "How would you repair a nightly data pipeline?"),
        ("technical", "What is a mutex?"),
    ]


def test_a_technology_stack_is_not_a_data_structure_and_job_adverts_are_not_read() -> None:
    advert = WebPage("Northwind hiring", "https://jobs.example/northwind", "- What is SQL?")
    stack = page(text="Which tech stack does Northwind use? A full stack developer sorts mail.")
    result = findings("Northwind", [advert, stack])
    assert result.dsa == [] and len(result.sources) == 1


def test_a_long_problem_is_never_cut_in_the_middle() -> None:
    text = "- Given a list, return its sum. " + "It has many numbers " * 20
    (question,) = questions_in(page(text=text), "Northwind")
    assert question.text == "Given a list, return its sum."
    assert question.full_text and question.full_text.endswith("many numbers")
    (short,) = questions_in(page(text="- What is a mutex? It is a lock."), "Northwind")
    assert (short.text, short.full_text) == ("What is a mutex?", None)


def test_pages_about_other_companies_and_member_sites_are_not_read() -> None:
    result = findings(
        "Northwind",
        [
            page(),
            page("https://prep.example/northwind#comments"),
            page("https://prep.example/contoso", PAGE.replace("Northwind", "Contoso"), "Contoso"),
            page("https://www.glassdoor.co.in/northwind", "- What is a semaphore?"),
        ],
    )
    assert [source.url for source in result.sources] == ["https://prep.example/northwind"]
    assert [source.url for source in result.more] == ["https://www.glassdoor.co.in/northwind"]
    assert "semaphore" not in result.model_dump_json(include={"questions"})
    assert [(item.name, item.pages) for item in result.rounds] == [
        ("Online test", 1),
        ("Coding or technical round", 1),
        ("HR round", 1),
    ]
    assert {item.name for item in result.dsa} >= {"Arrays", "Hash tables", "Stacks and queues"}
    assert [item.name for item in result.ai] == ["Overfitting and regularisation"]
    assert {item.published for item in result.questions} == {"2026-03-01"}


@pytest.mark.parametrize(
    ("typed", "short"),
    [("  Zoho  Corporation Pvt. Ltd. ", "Zoho"), ("TCS", "TCS"), ("Limited", "Limited")],
)
def test_legal_forms_are_left_out_of_the_search(typed: str, short: str) -> None:
    assert short_name(typed) == short


class Stub(BaseHTTPRequestHandler):
    status = 200
    reply: Any = {}
    seen: list[dict[str, Any]] = []

    def do_POST(self) -> None:
        body = self.rfile.read(int(self.headers["Content-Length"]))
        Stub.seen.append({**json.loads(body), "key": self.headers["Authorization"]})
        self.send_response(Stub.status)
        self.end_headers()
        self.wfile.write(json.dumps(Stub.reply).encode())

    def log_message(self, *_args: Any) -> None:
        pass


@pytest.fixture
def web() -> Iterator[WebSearch]:
    server = HTTPServer(("127.0.0.1", 0), Stub)
    Stub.status, Stub.reply, Stub.seen = 200, {}, []
    Thread(target=server.serve_forever, daemon=True).start()
    yield WebSearch(f"http://127.0.0.1:{server.server_port}", "secret")
    server.shutdown()
    server.server_close()


def test_search_reads_pages_and_drops_unsafe_links(web: WebSearch) -> None:
    ok = {"title": "A", "url": "https://a.example/x", "content": "short", "raw_content": "full"}
    Stub.reply = {
        "results": [
            {**ok, "published_date": "Tue, 11 Mar 2025 17:00:00 GMT"},
            {**ok, "url": "https://b.example", "raw_content": None, "published_date": "recently"},
            {**ok, "url": "javascript:alert(1)"},
        ]
    }
    first, second = web.search("Northwind questions")
    assert (first.text, first.published) == ("full", "2025-03-11")
    assert (second.text, second.published) == ("short", None)
    assert Stub.seen[0]["key"] == "Bearer secret" and Stub.seen[0]["search_depth"] == "basic"


@pytest.mark.parametrize(
    ("status", "code"),
    [
        (401, "COMPANY_SEARCH_NOT_CONFIGURED"),
        (432, "COMPANY_SEARCH_LIMIT"),
        (429, "COMPANY_SEARCH_FAILED"),
        (200, "COMPANY_SEARCH_FAILED"),  # An answer without results.
    ],
)
def test_search_problems_have_a_clear_code(web: WebSearch, status: int, code: str) -> None:
    Stub.status = status
    with pytest.raises(ApplicationError) as caught:
        web.search("Northwind")
    assert caught.value.code == code


class MemoryGuides:
    def __init__(self) -> None:
        self.records: dict[str, dict[str, Any]] = {}
        self.searches: dict[str, dict[str, Any]] = {}
        self.used = 0

    async def get(self, guide_id: str) -> dict[str, Any] | None:
        return deepcopy(self.records.get(guide_id))

    async def start(self, record: dict[str, Any], replaces: str | None = None) -> bool:
        saved = self.records.get(record["_id"])
        if saved and saved["status"] != "failed" and saved["request_id"] != replaces:
            return False
        self.records[record["_id"]] = deepcopy(record)
        return True

    async def finish(self, guide_id: str, request_id: str, changes: dict[str, Any]) -> None:
        if self.records[guide_id]["request_id"] == request_id:
            self.records[guide_id].update(deepcopy(changes))

    async def pages(self, search_id: str, since: datetime) -> list[dict[str, Any]] | None:
        saved = self.searches.get(search_id)
        return saved["pages"] if saved and saved["searched_at"] >= since else None

    async def save_pages(self, record: dict[str, Any]) -> None:
        self.searches[record["_id"]] = deepcopy(record)

    async def spend(self, month: str) -> int:
        self.used += 1
        return self.used


class FakeWeb:
    def __init__(self) -> None:
        self.queries: list[str] = []
        self.problems: list[Exception] = []

    def search(self, query: str) -> list[WebPage]:
        self.queries.append(query)
        if self.problems:
            raise self.problems.pop()
        return [page()]


@pytest.fixture
def searching(api: Harness) -> Harness:  # noqa: F811
    service = api.app.state.companies
    service.repository, service.queue, service.web = MemoryGuides(), api.queue, FakeWeb()
    service.limiter = AttemptLimiter(MemorySecurityStore(), 24 * 60)
    service.student.profile = AsyncMock(return_value=SimpleNamespace(target_role_id="role_backend"))
    role = SimpleNamespace(id="role_backend", name="Backend Developer")
    service.student.knowledge.entity = AsyncMock(return_value=role)
    return api


def ask(harness: Harness, company: str = "Northwind") -> dict[str, Any]:
    response = harness.client.post(PATH, json={"company": company})
    assert response.status_code == 202, response.text
    result: dict[str, Any] = response.json()
    return result


def work(harness: Harness) -> None:
    jobs, harness.queue.jobs = harness.queue.jobs, {}
    for payload in jobs.values():
        asyncio.run(harness.app.state.companies.run(payload))


def test_a_guide_is_searched_once_and_shared(searching: Harness) -> None:
    web = searching.app.state.companies.web
    first = ask(searching)
    assert first["status"] == "queued" and first["findings"] is None
    ask(searching)
    assert len(searching.queue.jobs) == 1
    work(searching)
    assert len(web.queries) == 4
    # Nothing about the student leaves the server.
    assert all(set(query.split()) & {"Northwind"} for query in web.queries)
    assert not any("student" in query for query in web.queries)

    ready = searching.client.get(f"{PATH}/{first['guide_id']}").json()
    assert ready["status"] == "ready" and len(ready["findings"]["questions"]) == 6
    assert "request_id" not in ready and ready["practised"] == []
    assert ready["findings"]["questions"][0]["topics"] == ["Arrays"]
    searching.act_as(OTHER)
    assert ask(searching, " NORTHWIND  Ltd ") == ready
    assert searching.queue.jobs == {} and len(web.queries) == 4


def test_saved_questions_are_tidied_without_a_new_search(searching: Harness) -> None:
    service = searching.app.state.companies
    guide = ask(searching)
    work(searching)
    saved = service.repository.records[guide["guide_id"]]["findings"]["questions"]
    url = "https://other.example/northwind"
    for text in ("Explain deadlocks.", "How does this change at scale?", "Why join Agoda?"):
        saved.append({"text": text, "kind": "technical", "url": url, "published": None})
    shown = ask(searching)["findings"]["questions"]
    deadlock = next(item for item in shown if item["text"] == "What is a deadlock?")
    assert deadlock["also"] == [url] and deadlock["names"] is None
    assert [item["names"] for item in shown if item["names"]] == ["Agoda"]
    assert len(shown) == 7 and len(service.web.queries) == 4


def test_practised_questions_are_marked_for_their_own_student(searching: Harness) -> None:
    guide = ask(searching)
    work(searching)
    question = "What is a deadlock?"
    body = {**START, "interview_type": "custom", "custom_questions": [question]}
    session = searching.client.post(BASE, json=body).json()
    path = f"{PATH}/{guide['guide_id']}"
    assert searching.client.get(path).json()["practised"] == []
    searching.answer(f"{BASE}/{session['session_id']}", 0)
    assert searching.client.get(path).json()["practised"] == [question]
    searching.act_as(OTHER)
    assert searching.client.get(path).json()["practised"] == []


def test_some_failed_searches_still_give_a_guide_for_a_short_time(searching: Harness) -> None:
    service = searching.app.state.companies
    service.web.problems = [ApplicationError("COMPANY_SEARCH_FAILED")] * 3
    guide = ask(searching)
    work(searching)
    record = service.repository.records[guide["guide_id"]]
    assert record["status"] == "ready"
    assert (record["fresh_until"] - record["searched_at"]).days == 1

    # The next day only the searches that failed are repeated.
    record["fresh_until"] = datetime.now(UTC)
    ask(searching)
    work(searching)
    assert len(service.web.queries) == 7
    record = service.repository.records[guide["guide_id"]]
    assert (record["fresh_until"] - record["searched_at"]).days == 90


def test_a_second_role_repeats_only_the_searches_that_name_the_role(searching: Harness) -> None:
    service = searching.app.state.companies
    ask(searching)
    work(searching)
    role = SimpleNamespace(id="role_data", name="Data Engineer")
    service.student.knowledge.entity = AsyncMock(return_value=role)
    ask(searching)
    work(searching)
    assert len(service.web.queries) == 6 and service.repository.used == 6
    assert all("Data Engineer" in query for query in service.web.queries[4:])


def age(harness: Harness, guide: dict[str, Any], days: int) -> None:
    repository = harness.app.state.companies.repository
    record = repository.records[guide["guide_id"]]
    for item in (record, *repository.searches.values()):
        item["searched_at"] -= timedelta(days=days)
    record["fresh_until"] -= timedelta(days=days)


def test_a_guide_can_be_searched_again_after_a_week(searching: Harness) -> None:
    web = searching.app.state.companies.web
    again = {"company": "Northwind", "again": True}
    guide = ask(searching)
    work(searching)
    assert searching.client.post(PATH, json=again).json()["status"] == "ready"
    age(searching, guide, 8)
    assert ask(searching)["status"] == "ready"
    assert searching.client.post(PATH, json=again).json()["status"] == "queued"
    work(searching)
    assert ask(searching)["status"] == "ready" and len(web.queries) == 8


def test_old_results_are_shown_when_the_monthly_searches_are_used_up(searching: Harness) -> None:
    service = searching.app.state.companies
    service.searches_per_month = 4
    guide = ask(searching)
    work(searching)
    age(searching, guide, 100)
    assert ask(searching)["status"] == "queued"
    work(searching)
    shown = ask(searching)
    assert (shown["status"], shown["error"]) == ("ready", "COMPANY_SEARCH_LIMIT")
    assert shown["findings"]["questions"] and len(service.web.queries) == 4
    assert searching.queue.jobs == {}

    ask(searching, "Contoso")
    work(searching)
    refused = ask(searching, "Contoso")
    assert refused["status"] == "queued" and len(service.web.queries) == 4

    # Without a key, or after a student's daily searches, old results open too.
    service.web = None
    service.repository.records[guide["guide_id"]]["fresh_until"] = datetime.now(UTC)
    assert ask(searching)["status"] == "ready"


def test_a_used_up_plan_is_reported_at_once_and_an_outage_is_retried(searching: Harness) -> None:
    service = searching.app.state.companies
    service.web.problems = [ApplicationError("COMPANY_SEARCH_LIMIT")] * 4
    guide = ask(searching)
    work(searching)
    failed = searching.client.get(f"{PATH}/{guide['guide_id']}").json()
    assert (failed["status"], failed["error"]) == ("failed", "COMPANY_SEARCH_LIMIT")

    service.web.problems = [ApplicationError("COMPANY_SEARCH_FAILED")] * 4
    assert ask(searching)["status"] == "queued"
    payload = next(iter(searching.queue.jobs.values()))
    with pytest.raises(ApplicationError, match="COMPANY_SEARCH_FAILED"):
        work(searching)
    asyncio.run(service.failed(payload, "COMPANY_SEARCH_FAILED"))
    assert ask(searching)["status"] == "queued"
    work(searching)
    assert ask(searching)["status"] == "ready"


def test_new_searches_are_limited_and_saved_guides_are_not(searching: Harness) -> None:
    for number in range(NEW_SEARCHES_PER_DAY):
        ask(searching, f"Company {number}")
    work(searching)
    refused = searching.client.post(PATH, json={"company": "One more"})
    assert refused.status_code == 429
    assert ask(searching, "Company 1")["status"] == "ready"


def test_bad_requests_and_missing_setup_are_explained(searching: Harness) -> None:
    client, service = searching.client, searching.app.state.companies
    for company in ("x", "   ", "<script>", "a" * 81):
        assert client.post(PATH, json={"company": company}).status_code == 422
    assert client.get(f"{PATH}/{'0' * 32}").json()["error"]["code"] == "COMPANY_GUIDE_NOT_FOUND"
    service.web = None
    missing = client.post(PATH, json={"company": "Northwind"})
    assert missing.json()["error"]["code"] == "COMPANY_SEARCH_NOT_CONFIGURED"
    service.student.knowledge.entity = AsyncMock(return_value=None)
    assert client.post(PATH, json={"company": "Northwind"}).status_code == 404
    searching.app.dependency_overrides.clear()
    assert client.post(PATH, json={"company": "Northwind"}).status_code == 401
