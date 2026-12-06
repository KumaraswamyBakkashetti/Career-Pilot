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
    assert (
        feedback.matching_reference(feedback.DSA_QUESTION, bank)
        == feedback.DSA_REFERENCE
    )


def test_technical_score_is_withheld_and_matching_reference_is_shown(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setattr(
        feedback,
        "assess_category",
        lambda *args: feedback.Assessment(
            score=6, evidence="writes", recommendation="Give an example."
        ),
    )
    history = [
        {
            "stage": "technical",
            "question": "What is a database index, and what are its trade-offs?",
            "answer": "Indexes speed all writes and use no space.",
        }
    ]
    result = feedback.evaluate("Backend Developer", history, "model")
    by_key = {item["key"]: item for item in result["categories"]}
    assert by_key["backend"]["score"] is None
    assert "can slow writes" in by_key["backend"]["recommendation"]
    assert "score withheld" in by_key["backend"]["basis"]
    assert by_key["technical"]["score"] is None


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
    assert by_key["communication"]["score"] is None
    assert by_key["backend"]["score"] is None
    assert by_key["technical"]["score"] is None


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
            return json.dumps(
                {"message": {"content": json.dumps(next(values))}}
            ).encode()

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
        assert (
            client.post("/api/v1/interview/structured/feedback", json=body).status_code
            == 401
        )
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
