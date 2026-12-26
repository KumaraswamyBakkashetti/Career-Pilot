"""Interview results become skill evidence, and evidence changes what to practise next."""

import json
import re
from datetime import UTC, datetime, timedelta
from pathlib import Path
from types import SimpleNamespace
from typing import Any
from unittest.mock import AsyncMock

import pytest

from app.modules.coaching.priority import Observation, rank, skill_state
from app.modules.interview import feedback, structured
from app.modules.interview.llm import LanguageModel
from app.modules.interview.skill_questions import SKILL_QUESTIONS, question_for
from app.modules.student.models import GapItem
from tests.test_interview_history import BASE, OTHER, START, Harness, api  # noqa: F401

NOW = datetime(2026, 6, 1, tzinfo=UTC)
PLAN = "/api/v1/coaching/plan"
TECHNICAL = structured.STAGES.index("technical")


def requirement(skill: str, importance: str = "CORE", status: str = "UNVERIFIED") -> GapItem:
    return GapItem.model_construct(
        skill_id=f"skill_{skill.lower()}", skill_name=skill, importance=importance, status=status
    )


def seen(met: int, days_ago: int = 1) -> Observation:
    return Observation(
        session_id="interview_x",
        observed_at=NOW - timedelta(days=days_ago),
        met=met,
        total=4,
        missing=[],
    )


@pytest.mark.parametrize(
    ("newest_first", "state"),
    [
        ([], "NOT_TESTED"),
        ([seen(0)], "NEEDS_PRACTICE"),
        ([seen(2)], "NEEDS_PRACTICE"),
        ([seen(3)], "ANSWERED_WELL"),
        ([seen(3, days_ago=90)], "REFRESH"),
        ([seen(4, 1), seen(1, 5)], "UNSETTLED"),
        ([seen(1, 1), seen(4, 5)], "UNSETTLED"),
        ([seen(4, 1), seen(3, 5), seen(0, 9)], "ANSWERED_WELL"),
    ],
)
def test_state_uses_recent_results_and_admits_disagreement(
    newest_first: list[Observation], state: str
) -> None:
    assert skill_state(newest_first, NOW) == state


def test_rank_puts_weak_important_skills_first_and_answered_ones_last() -> None:
    required = [
        requirement("Python", status="SUPPORTED"),
        requirement("SQL"),
        requirement("HTTP"),
        requirement("Git", "EXPECTED"),
        requirement("Linux", "OPTIONAL"),
    ]
    evidence = {"skill_sql": [seen(1)], "skill_http": [seen(4)]}
    ranked = rank(required, evidence, NOW)
    assert [skill.skill_name for skill in ranked] == ["SQL", "Python", "Git", "Linux", "HTTP"]
    assert [skill.priority for skill in ranked] == [9, 6, 4, 2, 0]


def test_ties_start_with_the_skill_we_know_least_about() -> None:
    required = [
        requirement("A", status="SUPPORTED"),
        requirement("B", status="PARTIALLY_SUPPORTED"),
        requirement("D"),
        requirement("C"),
    ]
    assert [skill.skill_name for skill in rank(required, {}, NOW)] == ["C", "D", "B", "A"]


def test_follow_ups_stay_on_the_tested_skill(monkeypatch: pytest.MonkeyPatch) -> None:
    ctx = {
        "project_excerpt": "",
        "role_name": "Backend",
        "role_skills": ["SQL", "HTTP"],
        "confirmed_skills": [],
        "skills": [{"id": "skill_sql", "name": "SQL"}, {"id": "skill_http", "name": "HTTP"}],
        "focus_skill": "HTTP",
    }
    model = LanguageModel("test")
    history = [{"stage": "project_followup", "question": "Which HTTP codes?", "answer": "x " * 9}]
    asked = structured.next_question(ctx, history, "dsa", model)
    assert (asked["skill_id"], asked["focus"]) == ("skill_http", "HTTP")
    history.append({**asked, "answer": "y " * 9})
    monkeypatch.setattr(structured, "ask_model", lambda *_: "Which methods are not, and why?")
    follow_up = structured.next_question(ctx, history, "dsa", model)
    assert (follow_up["stage"], follow_up["skill_id"]) == ("technical_followup", "skill_http")


def test_every_skill_in_the_graph_has_its_own_questions() -> None:
    seed = Path(__file__).parents[1] / "knowledge_data" / "seed.json"
    entities = json.loads(seed.read_text(encoding="utf-8"))["entities"]
    assert set(SKILL_QUESTIONS) == {item["id"] for item in entities if item["kind"] == "Skill"}
    questions = [question for group in SKILL_QUESTIONS.values() for question in group]
    assert len(set(questions)) == len(questions) == 60
    assert max(map(len, questions)) <= 300
    for group in SKILL_QUESTIONS.values():
        for facts in group.values():
            assert len({fact.label for fact in facts}) == 4
            assert all(
                re.match(r"(says|names|mentions|gives|suggests) ", f.criterion) for f in facts
            )


def test_a_retry_gets_a_different_question_before_any_repeats() -> None:
    asked: list[str] = []
    for _ in range(6):
        question = question_for("skill_sql", asked)
        assert question is not None
        asked.insert(0, question)
    assert asked[:3] == asked[3:] and set(asked) == set(SKILL_QUESTIONS["skill_sql"])
    assert question_for("skill_unknown", asked) is None


@pytest.mark.parametrize(
    ("question", "counts"),
    [("How does Rust manage memory?", True), ("How do database indexes work?", False)],
)
def test_a_generated_question_counts_only_when_it_names_the_skill(
    question: str, counts: bool, monkeypatch: pytest.MonkeyPatch
) -> None:
    ctx = {
        "project_excerpt": "",
        "role_name": "Systems",
        "role_skills": ["Rust"],
        "confirmed_skills": [],
        "skills": [{"id": "skill_rust", "name": "Rust"}],
    }
    history = [{"stage": "project_followup", "question": "What was hard?", "answer": "x " * 9}]
    monkeypatch.setattr(structured, "ask_model", lambda *_: question)
    asked = structured.next_question(ctx, history, "dsa", LanguageModel("test"))
    assert asked["question"] == question and ("skill_id" in asked) is counts


def test_a_general_prepared_question_is_not_evidence_about_a_skill(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    ctx = {
        "project_excerpt": "",
        "role_name": "Backend",
        "role_skills": ["Rust"],
        "confirmed_skills": [],
        "skills": [{"id": "skill_rust", "name": "Rust"}],
    }
    history = [{"stage": "project_followup", "question": "Same question?", "answer": "x " * 9}]
    monkeypatch.setattr(structured, "ask_model", lambda *_: "Same question?")
    asked = structured.next_question(ctx, history, "dsa", LanguageModel("test"))
    assert asked["focus"] == "Prepared question" and "skill_id" not in asked
    history.append({"stage": "technical", "question": asked["question"], "answer": "y " * 9})
    monkeypatch.setattr(structured, "ask_model", lambda *_: "Which log would you read?")
    assert "skill_id" not in structured.next_question(ctx, history, "dsa", LanguageModel("test"))


@pytest.fixture
def coached(api: Harness, monkeypatch: pytest.MonkeyPatch) -> Harness:  # noqa: F811
    student = api.app.state.student
    comparison = SimpleNamespace(
        target_role_id="role_backend",
        knowledge_dataset_version="careerpilot-knowledge-v1",
        items=[requirement("HTTP"), requirement("SQL")],
    )
    monkeypatch.setattr(student, "compare", AsyncMock(return_value=comparison))
    resource = SimpleNamespace(name="PostgreSQL docs", url="https://www.postgresql.org/docs/")
    page = SimpleNamespace(items=[SimpleNamespace(entity=resource)])
    monkeypatch.setattr(student.knowledge, "related", AsyncMock(return_value=page))
    return api


def interview(api: Harness, skill_id: str) -> str:  # noqa: F811
    created = api.client.post(BASE, json={**START, "skill_id": skill_id})
    assert created.status_code == 201, created.text
    path = f"{BASE}/{created.json()['session_id']}"
    for index in range(TECHNICAL + 1):
        assert api.answer(path, index).status_code == 200
    api.client.post(f"{path}/finish", json={})
    score(api, path)
    return path


def score(api: Harness, path: str) -> None:  # noqa: F811
    api.client.post(f"{path}/feedback", json={"confirmed_reviewed": True, "regenerate": True})
    api.run_jobs()


def test_interview_results_change_the_next_recommendation(
    coached: Harness, monkeypatch: pytest.MonkeyPatch
) -> None:
    found = {"count": 1}

    def run_checks(checks: Any, *_: Any) -> list[bool]:
        return [index < found["count"] for index in range(len(checks))]

    monkeypatch.setattr(feedback, "run_checks", run_checks)

    def plan() -> list[tuple[str, str]]:
        items = coached.client.get(PLAN).json()["items"]
        return [(item["skill_name"], item["state"]) for item in items]

    assert plan() == [("HTTP", "NOT_TESTED"), ("SQL", "NOT_TESTED")]

    first = interview(coached, "skill_sql")
    assert coached.client.get(first).json()["turns"][TECHNICAL]["skill_name"] == "SQL"
    assert plan() == [("SQL", "NEEDS_PRACTICE"), ("HTTP", "NOT_TESTED")]
    weakest = coached.client.get(PLAN).json()["items"][0]
    # Feedback names the facts of the question that was asked, not general advice.
    assert weakest["observations"][0]["missing"] == [
        "What HAVING filters",
        "Aggregates",
        "Speed or example",
    ]
    assert weakest["resources"][0]["name"] == "PostgreSQL docs"

    found["count"] = 4
    second = interview(coached, "skill_sql")
    assert ("SQL", "UNSETTLED") in plan()

    # Corrected words are new evidence, so the earlier result stops counting at once.
    answers = [turn["answer"] for turn in coached.client.get(first).json()["turns"]]
    coached.client.put(f"{first}/transcript", json={"answers": [*answers[:-1], "Better words"]})
    assert plan() == [("HTTP", "NOT_TESTED"), ("SQL", "ANSWERED_WELL")]
    score(coached, first)
    assert len(coached.client.get(PLAN).json()["items"][1]["observations"]) == 2

    for path in (first, second):
        assert coached.client.delete(path).status_code == 200
    assert plan() == [("HTTP", "NOT_TESTED"), ("SQL", "NOT_TESTED")]


def test_plan_is_private_and_unknown_skills_cannot_be_chosen(
    coached: Harness, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(feedback, "run_checks", lambda checks, *_: [False] * len(checks))
    interview(coached, "skill_sql")
    coached.act_as(OTHER)
    items = coached.client.get(PLAN).json()["items"]
    assert all(item["observations"] == [] for item in items)
    unknown = coached.client.post(BASE, json={**START, "skill_id": "skill_unknown"})
    assert unknown.json()["error"]["code"] == "SKILL_NOT_FOUND"
    coached.app.dependency_overrides.clear()
    assert coached.client.get(PLAN).status_code == 401
