import json
from typing import Any

import pytest

from app.core.errors import ApplicationError
from app.modules.interview import feedback


def test_reference_matching_is_exact_and_handles_spoken_acknowledgement() -> None:
    bank = feedback.references()
    question = "What is a database index, and what are its trade-offs?"
    assert feedback.matching_reference("Thank you for sharing. " + question, bank)
    assert feedback.matching_reference(question + " And joins?", bank) is None
    assert feedback.matching_reference(feedback.DSA_QUESTION, bank) == feedback.DSA_REFERENCE
    assert (
        feedback.matching_reference("For our final round: " + feedback.DSA_QUESTION, bank)
        == feedback.DSA_REFERENCE
    )


def test_answered_categories_receive_scores_and_readiness_summary(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setattr(
        feedback,
        "assess_category",
        lambda label, turns, model: feedback.Assessment(
            score=8,
            evidence=turns[0]["answer"][:20],
            recommendation="Explain latency and memory trade-offs.",
        ),
    )
    history = [
        {
            "stage": "introduction",
            "question": "Could you introduce yourself?",
            "answer": "I am a backend engineer building APIs.",
        },
        {
            "stage": "project",
            "question": "Describe your project?",
            "answer": "I built a FastAPI and PostgreSQL service.",
        },
        {
            "stage": "technical",
            "question": "What is a database index, and what are its trade-offs?",
            "answer": "Indexes speed reads using B-trees while slowing writes.",
        },
        {
            "stage": "final",
            "question": feedback.DSA_QUESTION,
            "answer": "Use a hash map for O(n) time and O(n) space.",
        },
    ]
    result = feedback.evaluate("Backend Developer", history, "model")
    by_key = {item["key"]: item for item in result["categories"]}
    assert by_key["introduction"]["score"] == 8
    assert by_key["project"]["score"] == 8
    assert by_key["technical"]["score"] == 8
    assert by_key["final"]["score"] == 8
    assert by_key["communication"]["score"] == 8
    assert by_key["technical"]["basis"] == "Draft reference matched"
    assert by_key["final"]["basis"] == "Draft reference matched"
    assert result["readiness"]["overall_score"] == 8.0
    assert result["readiness"]["overall_percent"] == 80
    assert result["readiness"]["level"] == "Interview-ready"
    assert result["readiness"]["rounds_completed"] == 4


def test_categories_without_relevant_answers_are_unscored(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setattr(
        feedback,
        "assess_category",
        lambda *args: feedback.Assessment(
            score=6, evidence="I built APIs", recommendation="Add a concrete example."
        ),
    )
    result = feedback.evaluate(
        "Backend Developer",
        [{"stage": "introduction", "question": "Tell me?", "answer": "I built APIs"}],
        "model",
    )
    by_key = {x["key"]: x for x in result["categories"]}
    assert by_key["introduction"]["score"] == 6
    assert by_key["communication"]["score"] == 6
    assert by_key["project"]["score"] is None
    assert by_key["technical"]["score"] is None
    assert by_key["final"]["score"] is None
    assert result["readiness"]["level"] == "Partial session"
    assert result["readiness"]["rounds_completed"] == 1


def test_evaluate_uses_single_batch_ollama_call_and_grounds_evidence(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    calls = 0

    class Response:
        def __enter__(self) -> "Response":
            return self

        def __exit__(self, *args: Any) -> None:
            pass

        def read(self, size: int) -> bytes:
            payload = {
                "introduction": {
                    "score": 8,
                    "evidence": "paraphrased intro",
                    "recommendation": "Highlight backend scale numbers.",
                },
                "communication": {
                    "score": 7,
                    "evidence": "building FastAPI services",
                    "recommendation": "Keep answers structured around trade-offs.",
                },
            }
            return json.dumps({"message": {"content": json.dumps(payload)}}).encode()

    class Opener:
        def open(self, *args: Any, **kwargs: Any) -> Response:
            nonlocal calls
            calls += 1
            return Response()

    monkeypatch.setattr(feedback.urllib.request, "build_opener", lambda *args: Opener())
    history = [
        {
            "stage": "introduction",
            "question": "Could you introduce yourself?",
            "answer": "I enjoy building FastAPI services and distributed APIs.",
        }
    ]
    result = feedback.evaluate("Backend Developer", history, "qwen2.5:1.5b")
    assert calls == 1
    by_key = {item["key"]: item for item in result["categories"]}
    assert by_key["introduction"]["score"] == 8
    assert (
        by_key["introduction"]["evidence"]
        == "I enjoy building FastAPI services and distributed APIs"
    )
    assert by_key["communication"]["score"] == 7
    assert by_key["communication"]["evidence"] == "building FastAPI services"


def test_evidence_must_come_from_the_candidate_answer(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    values = iter(
        [
            {
                "score": 8,
                "evidence": "invented claim",
                "recommendation": "Describe a design choice.",
            },
            {
                "score": 6,
                "evidence": "built an API",
                "recommendation": "Describe a design choice.",
            },
        ]
    )

    class Response:
        def __enter__(self) -> "Response":
            return self

        def __exit__(self, *args: Any) -> None:
            pass

        def read(self, size: int) -> bytes:
            return json.dumps({"message": {"content": json.dumps(next(values))}}).encode()

    class Opener:
        def open(self, *args: Any, **kwargs: Any) -> Response:
            return Response()

    monkeypatch.setattr(feedback.urllib.request, "build_opener", lambda *args: Opener())
    result = feedback.assess_category(
        "Self-introduction",
        [{"question": "Tell me?", "answer": "I built an API."}],
        "model",
    )
    assert result.score == 6
    assert result.evidence == "built an API"


def test_bad_evidence_after_retries_is_rejected(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    class Response:
        def __enter__(self) -> "Response":
            return self

        def __exit__(self, *args: Any) -> None:
            pass

        def read(self, size: int) -> bytes:
            return json.dumps(
                {
                    "message": {
                        "content": json.dumps(
                            {
                                "score": 9,
                                "evidence": "invented",
                                "recommendation": "Practice more examples.",
                            }
                        )
                    }
                }
            ).encode()

    class Opener:
        def open(self, *args: Any, **kwargs: Any) -> Response:
            return Response()

    monkeypatch.setattr(feedback.urllib.request, "build_opener", lambda *args: Opener())
    with pytest.raises(ApplicationError) as error:
        feedback.assess_category(
            "Technical concepts",
            [{"question": "Explain?", "answer": "A real answer"}],
            "model",
        )
    assert error.value.code == "INTERVIEW_LLM_INVALID_OUTPUT"


def test_feedback_endpoint_requires_auth_and_review(settings, probes, monkeypatch):
    from fastapi.testclient import TestClient

    from app.main import create_app
    from app.modules.interview import service
    from app.modules.student.models import StudentIdentity
    from app.modules.student.routes import identity

    app = create_app(settings, dict(probes))
    monkeypatch.setattr(
        feedback,
        "evaluate",
        lambda role, history, model: {"categories": [], "model": model},
    )
    body = {
        "role_name": "Backend Developer",
        "history": [
            {
                "stage": "introduction",
                "question": "Introduce yourself?",
                "answer": "I build APIs.",
            }
        ],
        "confirmed_reviewed": True,
    }
    with TestClient(app) as client:
        assert client.post("/api/v1/interview/structured/feedback", json=body).status_code == 401
        app.dependency_overrides[identity] = lambda: StudentIdentity(
            student_id="student_" + "a" * 32
        )
        assert (
            client.post(
                "/api/v1/interview/structured/feedback",
                json={**body, "confirmed_reviewed": False},
            ).status_code
            == 422
        )
        response = client.post("/api/v1/interview/structured/feedback", json=body)
        assert response.status_code == 200
        assert response.headers["Cache-Control"] == "no-store"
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
