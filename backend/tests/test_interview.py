import io
import json
import queue
import wave
from typing import Any

import pytest
from fastapi.testclient import TestClient

from app.core.errors import ApplicationError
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


class FakeSpeechWorker:
    """Stands in for the subprocess and answers each line with the next prepared reply."""

    def __init__(self, replies: list[str]) -> None:
        self.replies = replies
        self.stdin = self
        self.sent: list[dict[str, Any]] = []

    def poll(self) -> None:
        return None

    def write(self, line: str) -> None:
        self.sent.append(json.loads(line))
        assert service._responses is not None
        service._responses.put(self.replies.pop(0))

    def flush(self) -> None:
        pass

    def close(self) -> None:
        pass

    def wait(self, timeout: float | None = None) -> int:
        return 0


def test_one_failed_recording_keeps_the_speech_worker_running(monkeypatch: Any) -> None:
    worker = FakeSpeechWorker(['{"error": "transcription failed"}', '{"transcript": "Hello"}'])
    monkeypatch.setattr(service, "_worker", worker)
    monkeypatch.setattr(service, "_responses", queue.Queue())
    with pytest.raises(ApplicationError) as failure:
        service.transcribe(wav_bytes())
    assert failure.value.code == "INTERVIEW_UNAVAILABLE"
    assert service._worker is worker
    assert service.transcribe(wav_bytes()) == {"transcript": "Hello"}


def test_speech_check_reports_whether_models_load(
    settings: Any, probes: dict[str, Probe], monkeypatch: Any, tmp_path: Any
) -> None:
    python = tmp_path / "python"
    python.touch()
    monkeypatch.setattr(service, "SPEECH_PYTHON", python)
    app = create_app(settings, dict(probes))
    with TestClient(app) as client:
        assert client.get("/api/v1/interview/speech").status_code == 401
        app.dependency_overrides[identity] = lambda: StudentIdentity(
            student_id="student_" + "a" * 32
        )
        monkeypatch.setattr(service, "_responses", queue.Queue())
        # An empty line is what the reader sends once the worker process has exited.
        monkeypatch.setattr(service, "_worker", FakeSpeechWorker([""]))
        assert client.get("/api/v1/interview/speech").status_code == 503
        worker = FakeSpeechWorker(['{"ready": true}'])
        monkeypatch.setattr(service, "_responses", queue.Queue())
        monkeypatch.setattr(service, "_worker", worker)
        assert client.get("/api/v1/interview/speech").json() == {"ready": True}
        assert worker.sent == [{"warm": True}]
