"""Bridge to the existing isolated research environments, without persisting attempts."""

import io
import json
import os
import subprocess
import tempfile
import threading
import wave
from pathlib import Path
from typing import Any

from app.core.errors import ApplicationError

ROOT = Path(__file__).resolve().parents[4]
IAEM = ROOT / "research" / "iaem"
PYTHON = IAEM / ".venv" / ("Scripts/python.exe" if os.name == "nt" else "bin/python")
SCRIPT = IAEM / "voice_interview.py"
BANK = IAEM / "questions.json"
MAX_BYTES = 20 * 1024 * 1024
_slot = threading.BoundedSemaphore(1)


def questions() -> list[dict[str, str]]:
    try:
        bank = json.loads(BANK.read_text(encoding="utf-8"))
        return [
            {"id": q["id"], "question": q["question"], "domain": q["domain"]}
            for q in bank["questions"]
        ]
    except (OSError, KeyError, ValueError, TypeError) as exc:
        raise ApplicationError("INTERVIEW_UNAVAILABLE") from exc


def validate_audio(content: bytes) -> None:
    if len(content) > MAX_BYTES:
        raise ApplicationError("INTERVIEW_AUDIO_TOO_LARGE")
    try:
        with wave.open(io.BytesIO(content), "rb") as audio:
            channels, width, rate, frames = (
                audio.getnchannels(),
                audio.getsampwidth(),
                audio.getframerate(),
                audio.getnframes(),
            )
            if (
                audio.getcomptype() != "NONE"
                or channels not in (1, 2)
                or width not in (1, 2, 3, 4)
                or not 8000 <= rate <= 48000
                or not 0 < frames <= rate * 120
                or len(audio.readframes(frames)) != frames * channels * width
            ):
                raise ValueError("Invalid WAV")
    except (wave.Error, EOFError, ValueError, ZeroDivisionError) as exc:
        raise ApplicationError("INTERVIEW_INVALID_AUDIO") from exc


def run_model(args: list[str]) -> None:
    if not PYTHON.is_file() or not SCRIPT.is_file():
        raise ApplicationError("INTERVIEW_UNAVAILABLE")
    if not _slot.acquire(blocking=False):
        raise ApplicationError("INTERVIEW_BUSY")
    try:
        subprocess.run(
            [str(PYTHON), str(SCRIPT), *args, "--local-files-only"],
            cwd=IAEM,
            check=True,
            stdout=subprocess.DEVNULL,
            stderr=subprocess.DEVNULL,
            timeout=180,
        )
    except (OSError, subprocess.SubprocessError) as exc:
        raise ApplicationError("INTERVIEW_UNAVAILABLE") from exc
    finally:
        _slot.release()


def transcribe(content: bytes) -> dict[str, str]:
    validate_audio(content)
    with tempfile.TemporaryDirectory(prefix="careerpilot-interview-") as directory:
        root = Path(directory)
        audio, draft, reviewed = root / "audio.wav", root / "draft.json", root / "review.txt"
        audio.write_bytes(content)
        run_model(
            [
                "transcribe",
                "--audio",
                str(audio),
                "--draft",
                str(draft),
                "--review-file",
                str(reviewed),
            ]
        )
        try:
            return {"transcript": reviewed.read_text(encoding="utf-8").strip()}
        except OSError as exc:
            raise ApplicationError("INTERVIEW_UNAVAILABLE") from exc


def evaluate(question_id: str, transcript: str) -> dict[str, Any]:
    if question_id not in {q["id"] for q in questions()}:
        raise ApplicationError("INTERVIEW_QUESTION_NOT_FOUND")
    with tempfile.TemporaryDirectory(prefix="careerpilot-interview-") as directory:
        root = Path(directory)
        reviewed, output = root / "review.txt", root / "feedback.json"
        reviewed.write_text(transcript, encoding="utf-8")
        run_model(
            [
                "evaluate",
                "--question-id",
                question_id,
                "--reviewed",
                str(reviewed),
                "--confirm-reviewed",
                "--output",
                str(output),
            ]
        )
        try:
            result: dict[str, Any] = json.loads(output.read_text(encoding="utf-8"))
            return result
        except (OSError, ValueError) as exc:
            raise ApplicationError("INTERVIEW_UNAVAILABLE") from exc
