import json
from typing import Any

import pytest

from app.modules.interview import feedback, llm

MODEL = llm.LanguageModel("model")
FULL = [
    {"stage": "introduction", "question": "Who are you?", "answer": "A backend engineer."},
    {"stage": "project", "question": "What did you build?", "answer": "An order service."},
    {"stage": "technical", "question": "What is an index?", "answer": "A sorted copy of keys."},
    {"stage": "final", "question": feedback.DSA_QUESTION, "answer": "Use a hash map."},
]


def model_says(monkeypatch: pytest.MonkeyPatch, decide: Any) -> list[dict[str, Any]]:
    """Answer every check with decide(criterion, prompt), and record what was asked."""
    asked: list[dict[str, Any]] = []

    def chat(self: Any, system: str, data: Any, schema: Any, temperature: float, _n: int) -> str:
        asked.append({**data, "temperature": temperature + self.variation})
        if "check" in data:
            return json.dumps({"result": "yes" if decide(data["check"], system) else "no"})
        return json.dumps({key: decide(text, system) for key, text in data["checks"].items()})

    monkeypatch.setattr(llm.LanguageModel, "chat", chat)
    return asked


def by_key(result: dict[str, Any]) -> dict[str, Any]:
    return {item["key"]: item for item in result["categories"]}


def test_a_complete_strong_interview_is_ready(monkeypatch: pytest.MonkeyPatch) -> None:
    asked = model_says(monkeypatch, lambda *_: True)
    result = feedback.evaluate("Backend Developer", FULL, MODEL)
    assert [item["score"] for item in result["categories"]] == [9, 9, 9, 9]
    assert result["readiness"]["level"] == "Interview-ready"
    assert result["readiness"]["rounds_completed"] == 4
    assert {item["temperature"] for item in asked} == {0.0}


def test_missing_points_lower_the_score_and_become_advice(monkeypatch: pytest.MonkeyPatch) -> None:
    model_says(monkeypatch, lambda check, _: "trade-off" not in check and "tested" not in check)
    result = by_key(feedback.evaluate("Backend Developer", FULL, MODEL))
    assert result["project"]["score"] == 7
    assert result["project"]["recommendation"].startswith("Describe how you tested")
    assert {"label": "Costs and limits", "met": False} in result["technical"]["checks"]


@pytest.mark.parametrize("doubter", ["against a list", "one fact"])
@pytest.mark.parametrize("with_examples", [True, False])
def test_every_way_of_asking_must_agree(
    monkeypatch: pytest.MonkeyPatch, doubter: str, with_examples: bool
) -> None:
    def decide(_check: str, system: str) -> bool:
        return not (doubter in system and ("Example." in system) == with_examples)

    model_says(monkeypatch, decide)
    result = feedback.evaluate("Backend Developer", FULL, MODEL)
    assert [item["score"] for item in result["categories"]] == [1, 1, 1, 1]
    assert result["readiness"]["level"] == "Needs practice"


def test_only_unanswered_rounds_are_left_unscored(monkeypatch: pytest.MonkeyPatch) -> None:
    model_says(monkeypatch, lambda *_: False)
    turns = [{**FULL[2], "answer": "I don't know."}, {**FULL[1], "answer": " "}]
    result = feedback.evaluate("Backend Developer", turns, MODEL)
    assert by_key(result)["technical"]["score"] == 1
    assert by_key(result)["project"]["score"] is None
    assert result["readiness"]["level"] == "Partial session"


def test_the_final_round_uses_checks_for_its_type(monkeypatch: pytest.MonkeyPatch) -> None:
    model_says(monkeypatch, lambda *_: True)
    other = [{**FULL[3], "question": "How would you check a model can be trusted?"}]
    for turns, label in ((FULL, "Time complexity"), (other, "Risks and limits")):
        checks = by_key(feedback.evaluate("Role", turns, MODEL))["final"]["checks"]
        assert label in {check["label"] for check in checks}


def test_unusable_replies_are_retried_differently_then_left_unscored(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    temperatures: list[float] = []

    def chat(self: Any, _system: str, _data: Any, _schema: Any, heat: float, _n: int) -> str:
        temperatures.append(heat + self.variation)
        return '{"check_1": "perhaps"}'

    monkeypatch.setattr(llm.LanguageModel, "chat", chat)
    result = by_key(feedback.evaluate("Role", FULL[:1], MODEL))["introduction"]
    assert temperatures == [0.0, 0.2, 0.4]
    assert result["score"] is None and "Try scoring again" in result["recommendation"]


def test_whole_answers_are_read_within_one_shared_limit(monkeypatch: pytest.MonkeyPatch) -> None:
    asked = model_says(monkeypatch, lambda *_: True)
    spoken = "word " * 700 + "then I moved the work to a queue"
    feedback.evaluate("Role", [{**FULL[1], "answer": spoken}] * 2, MODEL)
    assert all(item["answer"].count("to a queue") == 2 for item in asked)
    asked.clear()
    feedback.evaluate("Role", [{**FULL[1], "answer": "x" * 4000}] * 8, MODEL)
    assert all(len(item["answer"]) <= feedback.ANSWER_BUDGET + 8 for item in asked)


def test_transcription_forwards_bounded_hints(settings, probes, monkeypatch):
    from fastapi.testclient import TestClient

    from app.main import create_app
    from app.modules.interview import service
    from app.modules.student.models import StudentIdentity
    from app.modules.student.routes import identity

    app = create_app(settings, dict(probes))
    with TestClient(app) as client:
        app.dependency_overrides[identity] = lambda: StudentIdentity(
            student_id="student_" + "a" * 32
        )
        captured = []
        monkeypatch.setattr(
            service,
            "transcribe",
            lambda content, hints: (
                captured.append((content, hints)),
                {"transcript": "ok"},
            )[1],
        )
        response = client.post(
            "/api/v1/interview/transcribe",
            files={"file": ("a.wav", b"audio", "audio/wav")},
            data={"hints": "Kumaraswamy, PostgreSQL"},
        )
        assert response.status_code == 200
        assert captured == [(b"audio", "Kumaraswamy, PostgreSQL")]
        assert (
            client.post(
                "/api/v1/interview/transcribe",
                files={"file": ("a.wav", b"audio", "audio/wav")},
                data={"hints": "x" * 501},
            ).status_code
            == 422
        )
