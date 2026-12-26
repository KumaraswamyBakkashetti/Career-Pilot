"""Server-owned interview sessions, exercised through the HTTP API with in-memory stores."""

import asyncio
from collections.abc import Iterator
from copy import deepcopy
from typing import Any
from unittest.mock import AsyncMock

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

from app.core.config import Settings
from app.core.errors import ApplicationError
from app.main import create_app
from app.modules.interview import feedback, structured
from app.modules.student.models import StudentIdentity
from app.modules.student.routes import identity
from tests.conftest import Probe

OWNER, OTHER = "student_" + "a" * 32, "student_" + "b" * 32
ROLE, RESUME = "role_backend", "resume_" + "c" * 32
BASE = "/api/v1/interview/sessions"
START = {"role_id": ROLE, "resume_id": RESUME, "final_round": "dsa"}
LONG = "I build reliable services and explain each design choice clearly"


class MemoryInterviews:
    def __init__(self) -> None:
        self.records: dict[str, dict[str, Any]] = {}

    async def create(self, record: dict[str, Any]) -> None:
        self.records[record["session_id"]] = deepcopy(record)

    async def get(self, student_id: str, session_id: str) -> dict[str, Any] | None:
        record = self.records.get(session_id)
        return deepcopy(record) if record and record["student_id"] == student_id else None

    async def recent(self, student_id: str) -> list[dict[str, Any]]:
        return [deepcopy(r) for r in self.records.values() if r["student_id"] == student_id]

    async def scored(self, student_id: str) -> list[dict[str, Any]]:
        ready = [r for r in await self.recent(student_id) if (r["feedback"] or {}).get("result")]
        return sorted(ready, key=lambda record: record["created_at"], reverse=True)

    async def replace_if(
        self, record: dict[str, Any], changes: dict[str, Any]
    ) -> dict[str, Any] | None:
        stored = self.records.get(record["session_id"])
        if stored is None or stored["version"] != record["version"]:
            return None
        stored.update(deepcopy(changes), version=stored["version"] + 1)
        return deepcopy(stored)

    async def save_feedback(
        self, student_id: str, session_id: str, request_id: str, value: dict[str, Any]
    ) -> bool:
        stored = self.records.get(session_id)
        if not stored or (stored["feedback"] or {}).get("request_id") != request_id:
            return False
        stored["feedback"] = value
        return True

    async def delete(self, student_id: str, session_id: str) -> bool:
        if await self.get(student_id, session_id) is None:
            return False
        del self.records[session_id]
        return True


class MemoryQueue:
    def __init__(self) -> None:
        self.jobs: dict[str, dict[str, Any]] = {}

    async def enqueue(self, kind: str, key: str, payload: dict[str, Any]) -> None:
        self.jobs.setdefault(key, payload)


class Harness:
    def __init__(self, app: FastAPI, client: TestClient) -> None:
        self.app = app
        self.client = client
        self.sessions = app.state.interviews.sessions
        self.repository = MemoryInterviews()
        self.queue = MemoryQueue()
        self.sessions.repository = self.repository
        self.sessions.queue = self.queue
        self.act_as(OWNER)

    def act_as(self, student_id: str) -> None:
        self.app.dependency_overrides[identity] = lambda: StudentIdentity(student_id=student_id)

    def start(self) -> str:
        response = self.client.post(BASE, json=START)
        assert response.status_code == 201, response.text
        return f"{BASE}/{response.json()['session_id']}"

    def answer(self, path: str, index: int, answer: str = LONG) -> Any:
        return self.client.post(f"{path}/answers", json={"turn_index": index, "answer": answer})

    def run_jobs(self) -> None:
        jobs, self.queue.jobs = self.queue.jobs, {}
        for payload in jobs.values():
            asyncio.run(self.sessions.run_feedback(payload))


@pytest.fixture
def api(
    settings: Settings, probes: dict[str, Probe], monkeypatch: pytest.MonkeyPatch
) -> Iterator[Harness]:
    context = {
        "role_id": ROLE,
        "role_name": "Backend Developer",
        "resume_id": RESUME,
        "project_excerpt": "Built a private resume API",
        "confirmed_skills": ["Python"],
        "role_skills": ["SQL", "HTTP"],
        "skills": [{"id": "skill_sql", "name": "SQL"}, {"id": "skill_http", "name": "HTTP"}],
    }
    monkeypatch.setattr(structured, "context", AsyncMock(side_effect=lambda *_: deepcopy(context)))
    monkeypatch.setattr(
        structured, "ask_model", lambda _system, data, _model: f"Discuss {data['stage']}?"
    )
    app = create_app(settings, dict(probes))
    with TestClient(app) as client:
        yield Harness(app, client)


def test_sessions_require_sign_in(api: Harness) -> None:
    api.app.dependency_overrides.clear()
    assert api.client.get(BASE).status_code == 401
    assert api.client.post(BASE, json=START).status_code == 401


def test_server_runs_the_whole_interview_in_order(api: Harness) -> None:
    path = api.start()
    for index, stage in enumerate(structured.STAGES):
        assert api.client.get(path).json()["current"]["stage"] == stage
        assert api.answer(path, index).status_code == 200
    finished = api.client.get(path).json()
    assert finished["status"] == "completed" and finished["current"] is None
    assert [turn["stage"] for turn in finished["turns"]] == list(structured.STAGES)
    # Resume text is only needed while questions are still being written.
    record = next(iter(api.repository.records.values()))
    assert record["context"] is None
    assert "context" not in finished and "student_id" not in finished


def test_changed_role_or_resume_cannot_start(api: Harness) -> None:
    changed = api.client.post(BASE, json={**START, "role_id": "role_other"})
    assert changed.status_code == 409
    assert changed.json()["error"]["code"] == "INTERVIEW_CONTEXT_CHANGED"


def test_clients_cannot_skip_ahead_or_rewrite_an_answer(api: Harness) -> None:
    path = api.start()
    assert api.answer(path, 3).status_code == 409
    assert api.answer(path, 0, "   ").status_code == 422
    assert api.answer(path, 0, "First answer").status_code == 200
    assert api.answer(path, 0, "A different answer").status_code == 409
    assert api.client.get(path).json()["turns"][0]["answer"] == "First answer"


def test_model_failure_keeps_the_answer_and_retry_does_not_duplicate_it(
    api: Harness, monkeypatch: pytest.MonkeyPatch
) -> None:
    path = api.start()

    def unavailable(*_args: Any) -> str:
        raise ApplicationError("INTERVIEW_LLM_UNAVAILABLE")

    with monkeypatch.context() as patch:
        patch.setattr(structured, "ask_model", unavailable)
        assert api.answer(path, 0).status_code == 503
    assert len(api.client.get(path).json()["turns"]) == 1
    retried = api.answer(path, 0)
    assert retried.status_code == 200
    assert len(retried.json()["turns"]) == 1
    assert retried.json()["current"]["stage"] == "introduction_followup"


def test_finishing_early_keeps_the_answer_in_progress(api: Harness) -> None:
    path = api.start()
    finished = api.client.post(f"{path}/finish", json={"turn_index": 0, "answer": "Last words"})
    assert finished.json()["status"] == "ended_early"
    assert finished.json()["turns"][0]["answer"] == "Last words"
    assert api.client.post(f"{path}/finish", json={}).json()["status"] == "ended_early"
    assert api.answer(path, 1).status_code == 409


def test_corrections_change_only_words_and_drop_old_feedback(
    api: Harness, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(feedback, "evaluate", lambda role, turns, *_: {"seen": turns})
    path = api.start()
    api.answer(path, 0, "I bild APIs")
    api.client.post(f"{path}/finish", json={})
    review = {"confirmed_reviewed": True}
    assert api.client.post(f"{path}/feedback", json=review).status_code == 202
    api.run_jobs()
    assert api.client.get(path).json()["feedback"]["status"] == "ready"

    assert api.client.put(f"{path}/transcript", json={"answers": ["a", "b"]}).status_code == 409
    fixed = api.client.put(f"{path}/transcript", json={"answers": ["I build APIs"]}).json()
    assert fixed["turns"][0]["answer"] == "I build APIs"
    assert fixed["turns"][0]["question"] == "Could you introduce yourself?"
    assert fixed["feedback"] is None


def test_feedback_is_queued_once_saved_and_regenerated_on_request(
    api: Harness, monkeypatch: pytest.MonkeyPatch
) -> None:
    runs: list[str] = []
    monkeypatch.setattr(
        feedback, "evaluate", lambda role, turns, *_: (runs.append(role), {"run": len(runs)})[1]
    )
    path = api.start()
    review = {"confirmed_reviewed": True}
    empty = api.client.post(f"{path}/feedback", json=review)
    assert empty.json()["error"]["code"] == "INTERVIEW_NO_ANSWERS"
    api.answer(path, 0)
    assert api.client.post(f"{path}/feedback", json={}).status_code == 422
    for _ in range(3):
        queued = api.client.post(f"{path}/feedback", json=review).json()
        assert queued["feedback"]["status"] == "queued"
    assert len(api.queue.jobs) == 1
    api.run_jobs()
    assert api.client.post(f"{path}/feedback", json=review).json()["feedback"]["result"] == {
        "run": 1
    }
    assert api.queue.jobs == {}
    api.client.post(f"{path}/feedback", json={**review, "regenerate": True})
    api.run_jobs()
    assert api.client.get(path).json()["feedback"]["result"] == {"run": 2}


def test_only_corrected_rounds_are_scored_again(
    api: Harness, monkeypatch: pytest.MonkeyPatch
) -> None:
    scored: list[str] = []

    def run_checks(checks: Any, turns: list[dict[str, str]], _model: Any) -> list[bool]:
        scored.append(turns[0]["stage"])
        return [len(scored) == 1] * len(checks)

    monkeypatch.setattr(feedback, "run_checks", run_checks)
    path = api.start()
    review = {"confirmed_reviewed": True, "regenerate": True}
    for index in range(3):
        api.answer(path, index)

    def scores() -> list[int | None]:
        api.client.post(f"{path}/feedback", json=review)
        api.run_jobs()
        result = api.client.get(path).json()["feedback"]["result"]
        return [item["score"] for item in result["categories"]]

    assert scores() == [9, 1, None, None]
    answers = [turn["answer"] for turn in api.client.get(path).json()["turns"]]
    for corrected in ("First correction", "Second correction"):
        api.client.put(f"{path}/transcript", json={"answers": [*answers[:2], corrected]})
        assert scores() == [9, 1, None, None]
    assert scores() == [9, 1, None, None]
    assert scored == ["introduction", "project", "project", "project"]


def test_stale_feedback_never_replaces_a_corrected_transcript(
    api: Harness, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(feedback, "evaluate", lambda *args: {"stale": True})
    path = api.start()
    api.answer(path, 0, "Old words")
    api.client.post(f"{path}/feedback", json={"confirmed_reviewed": True})
    api.client.put(f"{path}/transcript", json={"answers": ["New words"]})
    api.run_jobs()
    assert api.client.get(path).json()["feedback"] is None


def test_exhausted_feedback_reports_failure_and_can_be_requested_again(api: Harness) -> None:
    path = api.start()
    api.answer(path, 0)
    api.client.post(f"{path}/feedback", json={"confirmed_reviewed": True})
    payload = next(iter(api.queue.jobs.values()))
    asyncio.run(api.sessions.feedback_failed(payload, "INTERVIEW_LLM_UNAVAILABLE"))
    failed = api.client.get(path).json()["feedback"]
    assert failed["status"] == "failed" and failed["error"] == "INTERVIEW_LLM_UNAVAILABLE"
    again = api.client.post(f"{path}/feedback", json={"confirmed_reviewed": True}).json()
    assert again["feedback"]["status"] == "queued"
    assert len(api.queue.jobs) == 2


def test_other_students_cannot_see_or_change_a_session(api: Harness) -> None:
    path = api.start()
    api.answer(path, 0)
    api.act_as(OTHER)
    assert api.client.get(BASE).json() == []
    assert api.client.get(path).status_code == 404
    assert api.answer(path, 1).status_code == 404
    assert api.client.post(f"{path}/finish", json={}).status_code == 404
    assert api.client.put(f"{path}/transcript", json={"answers": ["x"]}).status_code == 404
    assert api.client.post(f"{path}/feedback", json={"confirmed_reviewed": True}).status_code == 404
    assert api.client.delete(path).status_code == 404
    api.act_as(OWNER)
    assert api.client.delete(path).status_code == 200
    assert api.client.get(BASE).json() == []


def test_history_survives_switching_interviews_off(api: Harness) -> None:
    path = api.start()
    api.app.state.interviews.enabled = False
    assert api.client.post(BASE, json=START).status_code == 503
    assert api.client.get(path).status_code == 200
    assert api.client.delete(path).status_code == 200
