"""Technical, behavioural, HR and custom interviews, and what the student sees afterwards."""

import json
from datetime import UTC, datetime
from types import SimpleNamespace
from typing import Any
from unittest.mock import AsyncMock

import pytest

from app.core.errors import ApplicationError
from app.modules.coaching import assistant
from app.modules.coaching.progress import practised, recent_activity
from app.modules.interview import feedback, structured
from app.modules.interview.llm import LanguageModel
from tests.test_interview_history import BASE, OTHER, START, Harness, api  # noqa: F401

COACHING = "/api/v1/coaching"
REVIEW = {"confirmed_reviewed": True}


class MemoryBookmarks:
    def __init__(self) -> None:
        self.values: dict[str, dict[str, datetime]] = {}

    async def saved(self, student_id: str) -> dict[str, datetime]:
        return dict(self.values.get(student_id, {}))

    async def save(self, student_id: str, resource_id: str) -> None:
        self.values.setdefault(student_id, {}).setdefault(resource_id, datetime.now(UTC))

    async def remove(self, student_id: str, resource_id: str) -> None:
        self.values.get(student_id, {}).pop(resource_id, None)


def run(api: Harness, **body: Any) -> dict[str, Any]:  # noqa: F811
    created = api.client.post(BASE, json={**START, **body})
    assert created.status_code == 201, created.text
    path = f"{BASE}/{created.json()['session_id']}"
    session = created.json()
    while session["status"] == "in_progress":
        session = api.answer(path, len(session["turns"])).json()
    api.client.post(f"{path}/feedback", json=REVIEW)
    api.run_jobs()
    result: dict[str, Any] = api.client.get(path).json()
    return result


@pytest.mark.parametrize("kind", ["technical", "behavioral", "hr"])
def test_each_type_follows_its_own_outline_and_is_scored_on_it(
    kind: Any,
    api: Harness,  # noqa: F811
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setattr(feedback, "run_checks", lambda checks, *_: [True] * len(checks))
    session = run(api, interview_type=kind)
    outline = structured.outline(kind)
    assert session["interview_type"] == kind
    assert [turn["stage"] for turn in session["turns"]] == list(outline)
    result = session["feedback"]["result"]
    assert [item["key"] for item in result["categories"]] == list(structured.rounds(outline))
    assert result["readiness"]["rounds_completed"] == result["readiness"]["total_rounds"]
    # Only questions the local model judges reliably get a score.
    assert (result["readiness"]["overall_score"] is None) == (kind == "hr")
    assert all(item["recommendation"] for item in result["categories"])


def test_a_custom_interview_asks_exactly_the_given_questions(
    api: Harness,  # noqa: F811
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setattr(feedback, "run_checks", lambda checks, *_: [True] * len(checks))
    questions = ["Why our company?", "How do you handle stress?"]
    session = run(api, interview_type="custom", custom_questions=questions)
    assert [turn["question"] for turn in session["turns"]] == questions
    categories = session["feedback"]["result"]["categories"]
    assert [item["score"] for item in categories] == [None, None]
    for body in (
        {"interview_type": "custom"},
        {"interview_type": "custom", "custom_questions": ["Why us?"] * 6},
        {"interview_type": "hr", "custom_questions": questions},
    ):
        assert api.client.post(BASE, json={**START, **body}).status_code == 422


def test_written_questions_change_from_one_interview_to_the_next(
    api: Harness,  # noqa: F811
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setattr(feedback, "run_checks", lambda checks, *_: [True] * len(checks))
    first = run(api, interview_type="behavioral")["turns"][0]["question"]
    second = run(api, interview_type="behavioral")["turns"][0]["question"]
    assert first != second and {first, second} <= set(structured.WRITTEN["teamwork"])


def test_every_written_question_fits_and_every_round_has_a_checklist() -> None:
    questions = [question for group in structured.WRITTEN.values() for question in group]
    assert len(set(questions)) == len(questions) and max(map(len, questions)) <= 270
    for stages in structured.OUTLINES.values():
        for name in structured.rounds(stages):
            assert name in feedback.LABELS and name in structured.ROUND_TITLES
            assert name in feedback.SELF_REVIEW or feedback._checks_for(name, [])


@pytest.fixture
def coached(api: Harness) -> Harness:  # noqa: F811
    coaching = api.app.state.coaching
    coaching.bookmarks = MemoryBookmarks()
    resource = SimpleNamespace(
        id="resource_python", kind="Resource", name="Python tutorial", url="https://docs.python.org"
    )
    skill = SimpleNamespace(entity=SimpleNamespace(name="Python"))
    knowledge = coaching.student.knowledge
    knowledge.list_entities = AsyncMock(
        side_effect=lambda kind, *_: SimpleNamespace(items=[resource] if kind == "Resource" else [])
    )
    knowledge.related = AsyncMock(return_value=SimpleNamespace(items=[skill]))
    knowledge.entity = AsyncMock(
        side_effect=lambda key, _kind: resource if key == resource.id else None
    )
    coaching.student.repository.resumes = AsyncMock(return_value=[])
    coaching.student.repository.evidence = AsyncMock(return_value=[])
    return api


def test_bookmarks_are_private_and_only_for_real_resources(coached: Harness) -> None:
    client = coached.client
    saved = lambda: client.get(f"{COACHING}/resources").json()[0]["saved"]  # noqa: E731
    assert saved() is False
    assert client.put(f"{COACHING}/bookmarks/resource_python").status_code == 200
    assert client.put(f"{COACHING}/bookmarks/resource_missing").status_code == 404
    assert saved() is True
    activity = client.get(f"{COACHING}/progress").json()["activity"]
    assert [(item["kind"], item["subject"]) for item in activity] == [
        ("BOOKMARK", "Python tutorial")
    ]
    coached.act_as(OTHER)
    assert saved() is False
    assert client.get(f"{COACHING}/progress").json()["activity"] == []


def test_progress_shows_only_what_happened(
    coached: Harness, monkeypatch: pytest.MonkeyPatch
) -> None:
    assert coached.client.get(f"{COACHING}/progress").json() == {"interviews": [], "activity": []}
    monkeypatch.setattr(
        feedback, "run_checks", lambda checks, *_: [n < 2 for n in range(len(checks))]
    )
    run(coached, interview_type="behavioral")
    coached.start()  # Nothing answered yet, so it is not practice.
    progress = coached.client.get(f"{COACHING}/progress").json()
    (interview,) = progress["interviews"]
    assert (interview["interview_type"], interview["answers"]) == ("behavioral", 6)
    assert interview["percent"] == 50
    assert [item["key"] for item in interview["rounds"]] == ["teamwork", "challenge", "leadership"]


def test_unscored_interviews_have_no_score() -> None:
    session = {
        "session_id": "interview_x",
        "role_name": "Backend",
        "created_at": datetime.now(UTC),
        "turns": [{}],
    }
    (item,) = practised([session])
    assert (item.interview_type, item.percent, item.rounds) == ("full", None, [])
    assert [a.kind for a in recent_activity([item], [], [], {}, {})] == ["INTERVIEW"]


def test_search_needs_two_letters_and_a_signed_in_student(coached: Harness) -> None:
    client = coached.client
    assert client.get(f"{COACHING}/search?q=py").json()[0]["name"] == "Python tutorial"
    assert client.get(f"{COACHING}/search?q=p").status_code == 422
    coached.app.dependency_overrides.clear()
    for path in ("search?q=py", "progress", "resources"):
        assert client.get(f"{COACHING}/{path}").status_code == 401


def test_assistant_retries_bad_output_then_admits_failure(monkeypatch: pytest.MonkeyPatch) -> None:
    replies = iter(["not json", json.dumps({"answer": "Practise SQL joins for an hour."})])
    monkeypatch.setattr(LanguageModel, "chat", lambda *_args, **_kwargs: next(replies))
    assert assistant.advise("What next?", {}, LanguageModel("test")).startswith("Practise SQL")
    monkeypatch.setattr(LanguageModel, "chat", lambda *_args, **_kwargs: "{}")
    with pytest.raises(ApplicationError, match="INTERVIEW_LLM_INVALID_OUTPUT"):
        assistant.advise("What next?", {}, LanguageModel("test"))
