import io
import wave
from typing import Any

from fastapi.testclient import TestClient

from app.main import create_app
from app.modules.interview import routes, service
from app.modules.student.models import StudentIdentity
from app.modules.student.routes import identity
from tests.conftest import Probe


def wav_bytes() -> bytes:
    buffer = io.BytesIO()
    with wave.open(buffer, "wb") as audio:
        audio.setnchannels(1)
        audio.setsampwidth(2)
        audio.setframerate(16000)
        audio.writeframes(b"\0\0" * 160)
    return buffer.getvalue()


def test_auth_review_and_wav_validation(
    settings: Any, probes: dict[str, Probe], monkeypatch: Any
) -> None:
    app = create_app(settings, dict(probes))
    with TestClient(app) as client:
        assert client.get("/api/v1/interview/questions").status_code == 401
        app.dependency_overrides[identity] = lambda: StudentIdentity(
            student_id="student_" + "a" * 32
        )
        monkeypatch.setattr(
            service,
            "questions",
            lambda: [{"id": "sql_index", "question": "Index?", "domain": "SQL"}],
        )
        monkeypatch.setattr(
            service,
            "transcribe",
            lambda content, hints="": (
                service.validate_audio(content),
                {"transcript": "draft"},
            )[1],
        )
        monkeypatch.setattr(
            service,
            "evaluate",
            lambda question, text: {
                "question_id": question,
                "reviewed_transcript": text,
            },
        )
        monkeypatch.setattr(
            routes,
            "generate_followup",
            lambda *args: {"question": "Why?", "model": "test"},
        )
        assert client.get("/api/v1/interview/questions").json()[0]["id"] == "sql_index"
        assert (
            client.post(
                "/api/v1/interview/transcribe",
                files={"file": ("x.wav", b"invalid", "audio/wav")},
            ).status_code
            == 422
        )
        response = client.post(
            "/api/v1/interview/transcribe",
            files={"file": ("x.wav", wav_bytes(), "audio/wav")},
        )
        assert response.json() == {"transcript": "draft"}
        payload = {
            "question_id": "sql_index",
            "transcript": "corrected",
            "confirmed_reviewed": False,
        }
        assert client.post("/api/v1/interview/evaluate", json=payload).status_code == 422
        payload["confirmed_reviewed"] = True
        assert (
            client.post("/api/v1/interview/evaluate", json=payload).json()["reviewed_transcript"]
            == "corrected"
        )
        followup_payload = {**payload, "current_question": "Index?", "history": []}
        assert (
            client.post(
                "/api/v1/interview/follow-up",
                json={**followup_payload, "confirmed_reviewed": False},
            ).status_code
            == 200
        )
        followup = client.post(
            "/api/v1/interview/follow-up",
            json={**followup_payload, "transcript": "It can slow writes"},
        )
        assert followup.status_code == 200
        assert followup.json()["question"] == "Why?"


def test_transcribe_preview_mode_forwards_mode(
    settings: Any, probes: dict[str, Probe], monkeypatch: Any
) -> None:
    app = create_app(settings, dict(probes))
    seen: list[str] = []
    with TestClient(app) as client:
        app.dependency_overrides[identity] = lambda: StudentIdentity(
            student_id="student_" + "a" * 32
        )
        monkeypatch.setattr(
            service,
            "transcribe",
            lambda content, hints="", mode="final": (
                seen.append(mode),
                {"transcript": "preview text"},
            )[1],
        )
        response = client.post(
            "/api/v1/interview/transcribe",
            data={"hints": "Python", "mode": "preview"},
            files={"file": ("x.wav", wav_bytes(), "audio/wav")},
        )
        assert response.status_code == 200
        assert response.json() == {"transcript": "preview text"}
        assert seen == ["preview"]
