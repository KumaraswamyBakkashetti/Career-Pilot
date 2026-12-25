"""Bridge to the existing isolated research environments, without persisting attempts."""

import atexit
import io
import json
import os
import queue
import subprocess
import tempfile
import threading
import wave
from pathlib import Path
from typing import Any, Literal

from app.core.errors import ApplicationError

ROOT = Path(__file__).resolve().parents[4]
IAEM = ROOT / "research" / "iaem"
PYTHON = IAEM / ".venv" / ("Scripts/python.exe" if os.name == "nt" else "bin/python")
SCRIPT = IAEM / "voice_interview.py"
BANK = IAEM / "questions.json"
MAX_BYTES = 20 * 1024 * 1024
_slot = threading.BoundedSemaphore(1)
SPEECH = ROOT / "research" / "speech"
SPEECH_PYTHON = SPEECH / ".venv" / ("Scripts/python.exe" if os.name == "nt" else "bin/python")
_worker: subprocess.Popen[str] | None = None
_responses: queue.Queue[str] | None = None


def close_speech_worker() -> None:
    global _worker, _responses
    process, _worker, _responses = _worker, None, None
    if process is not None:
        if process.stdin:
            try:
                process.stdin.close()
            except OSError:
                pass
        try:
            process.wait(timeout=3)
        except subprocess.TimeoutExpired:
            process.terminate()
            try:
                process.wait(timeout=3)
            except subprocess.TimeoutExpired:
                process.kill()
                process.wait()


atexit.register(close_speech_worker)


def _ask_speech_worker(payload: dict[str, Any]) -> dict[str, Any]:
    """Start the worker when needed and exchange one message. Callers must hold `_slot`."""
    global _worker, _responses
    if _worker is None or _worker.poll() is not None:
        close_speech_worker()
        _worker = subprocess.Popen(
            [str(SPEECH_PYTHON), "-u", str(SPEECH / "interview_worker.py")],
            stdin=subprocess.PIPE,
            stdout=subprocess.PIPE,
            stderr=subprocess.DEVNULL,
            text=True,
            encoding="utf-8",
            cwd=SPEECH,
        )
        responses: queue.Queue[str] = queue.Queue()
        _responses = responses
        output = _worker.stdout
        assert output is not None

        def read_responses() -> None:
            for line in output:
                responses.put(line)
            responses.put("")

        threading.Thread(target=read_responses, daemon=True).start()
    assert _worker.stdin is not None and _responses is not None
    try:
        _worker.stdin.write(json.dumps(payload) + "\n")
        _worker.stdin.flush()
        result = json.loads(_responses.get(timeout=180))
        if not isinstance(result, dict):
            raise ValueError("Speech worker failed")
        return result
    except (OSError, ValueError, queue.Empty) as exc:
        close_speech_worker()
        raise ApplicationError("INTERVIEW_UNAVAILABLE") from exc


def speech_transcript(
    path: Path, hints: str = "", mode: Literal["final", "preview"] = "final"
) -> str:
    payload = {"audio": str(path), "hints": hints}
    if mode == "preview":
        payload["mode"] = "preview"
    transcript = _ask_speech_worker(payload).get("transcript")
    if not isinstance(transcript, str):
        # One bad recording is not a reason to reload the models for the next one.
        raise ApplicationError("INTERVIEW_UNAVAILABLE")
    return transcript


def warm_speech() -> dict[str, bool]:
    """Load the speech models before the first answer, and prove that they load."""
    if not SPEECH_PYTHON.is_file():
        raise ApplicationError("INTERVIEW_UNAVAILABLE")
    if not _slot.acquire(timeout=60):
        raise ApplicationError("INTERVIEW_BUSY")
    try:
        if _ask_speech_worker({"warm": True}).get("ready") is not True:
            raise ApplicationError("INTERVIEW_UNAVAILABLE")
        return {"ready": True}
    except OSError as exc:
        raise ApplicationError("INTERVIEW_UNAVAILABLE") from exc
    finally:
        _slot.release()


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


def transcribe(
    content: bytes, hints: str = "", mode: Literal["final", "preview"] = "final"
) -> dict[str, str]:
    validate_audio(content)
    acquired = _slot.acquire(blocking=False) if mode == "preview" else _slot.acquire(timeout=15)
    if not acquired:
        raise ApplicationError("INTERVIEW_BUSY")
    try:
        with tempfile.TemporaryDirectory(prefix="careerpilot-interview-") as directory:
            audio = Path(directory) / "audio.wav"
            audio.write_bytes(content)
            transcript = (
                speech_transcript(audio, hints[:500], mode=mode)
                if mode == "preview"
                else speech_transcript(audio, hints[:500])
            )
            return {"transcript": transcript.strip()}
    except OSError as exc:
        raise ApplicationError("INTERVIEW_UNAVAILABLE") from exc
    finally:
        _slot.release()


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
