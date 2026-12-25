"""Attempt limits, revocation, startup recovery, jobs, capacity limits and metrics."""

import asyncio
import json
import threading
import time
from dataclasses import replace
from datetime import UTC, datetime
from typing import Any, cast

import pytest
from fastapi.testclient import TestClient
from pydantic import SecretStr, ValidationError

from app.application.jobs import MAX_ATTEMPTS, Job, JobHandler, JobWorker
from app.core.config import Settings
from app.core.errors import ApplicationError
from app.core.logging import JsonFormatter, request_id_context
from app.core.tracing import timed
from app.core.workpool import BoundedPool
from app.main import create_app
from app.modules.interview import remote_speech
from app.modules.student.auth import AuthService
from app.modules.student.models import LoginRequest, RegisterRequest
from app.modules.student.service import StudentService
from tests.conftest import Probe
from tests.test_interview import wav_bytes

STUDENT = "student_" + "a" * 32


class Accounts:
    def __init__(self) -> None:
        self.accounts: dict[str, dict[str, object]] = {}
        self.failures = 0

    async def initialize(self) -> None:
        if self.failures:
            self.failures -= 1
            raise ApplicationError()

    async def account_by_email(self, email: str) -> dict[str, object] | None:
        return self.accounts.get(email)

    async def create_account(
        self, student_id: str, email: str, password_hash: str, _profile: object
    ) -> None:
        self.accounts[email] = {"student_id": student_id, "password_hash": password_hash}

    async def account_by_id(self, student_id: str) -> dict[str, object] | None:
        return next((a for a in self.accounts.values() if a["student_id"] == student_id), None)

    async def session_version(self, student_id: str) -> int | None:
        account = await self.account_by_id(student_id)
        return None if account is None else cast(int, account.get("session_version", 0))

    async def set_password(self, student_id: str, password_hash: str) -> int | None:
        account = await self.account_by_id(student_id)
        if account is None:
            return None
        version = cast(int, account.get("session_version", 0)) + 1
        account.update(password_hash=password_hash, session_version=version)
        return version


class NoStorage:
    async def initialize(self) -> None:
        return


def student_service(**overrides: Any) -> tuple[StudentService, Accounts]:
    settings = Settings(_env_file=None, jwt_secret=SecretStr("x" * 32), **overrides)
    accounts = Accounts()
    return StudentService(settings, cast(Any, accounts), cast(Any, None), NoStorage()), accounts


def login(password: str) -> LoginRequest:
    return LoginRequest(email="person@example.com", password=password)


async def registered(**overrides: Any) -> StudentService:
    service, _ = student_service(**overrides)
    await service.initialize()
    await service.register(
        RegisterRequest(
            email="person@example.com", password="correct-password", display_name="Person"
        )
    )
    return service


async def test_password_guessing_is_limited_per_address_and_does_not_lock_the_owner_out() -> None:
    service = await registered(login_max_attempts=3)
    for _ in range(3):
        with pytest.raises(ApplicationError, match="INVALID_CREDENTIALS"):
            await service.login(login("wrong"), "attacker")
    with pytest.raises(ApplicationError) as limited:
        await service.login(login("correct-password"), "attacker")
    assert limited.value.code == "RATE_LIMITED" and (limited.value.retry_after or 0) > 0
    assert (await service.login(login("correct-password"), "owner")).access_token


async def test_parallel_guesses_cannot_slip_past_the_limit() -> None:
    service = await registered(login_max_attempts=3)
    results = await asyncio.gather(
        *(service.login(login("wrong"), "attacker") for _ in range(10)), return_exceptions=True
    )
    codes = [cast(ApplicationError, item).code for item in results]
    assert codes.count("INVALID_CREDENTIALS") == 3 and codes.count("RATE_LIMITED") == 7


async def test_successful_sign_in_clears_the_attempt_count() -> None:
    service = await registered(login_max_attempts=2)
    for _ in range(5):
        await service.login(login("correct-password"), "owner")


async def test_registration_waits_for_database_setup() -> None:
    service, _ = student_service()
    request = RegisterRequest(email="a@example.com", password="a-long-password", display_name="A")
    with pytest.raises(ApplicationError, match="DEPENDENCY_UNAVAILABLE"):
        await service.register(request)


async def test_unknown_accounts_still_cost_a_password_check(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    service, _ = student_service()
    checked: list[str] = []
    monkeypatch.setattr(
        service.auth.passwords, "verify", lambda password, _hash: bool(checked.append(password))
    )
    with pytest.raises(ApplicationError, match="INVALID_CREDENTIALS"):
        await service.login(login("anything"))
    assert checked == ["anything"]


async def test_revoked_tokens_stop_working_and_others_continue() -> None:
    settings = Settings(_env_file=None, jwt_secret=SecretStr("x" * 32))
    accounts = Accounts()
    accounts.accounts["person@example.com"] = {"student_id": STUDENT}
    auth = AuthService(settings, cast(Any, accounts))
    first, second = auth.token(STUDENT).access_token, auth.token(STUDENT).access_token
    await auth.revoke(first)
    await auth.revoke("not-a-token")
    with pytest.raises(ApplicationError, match="AUTHENTICATION_REQUIRED"):
        await auth.identity(first)
    assert (await auth.identity(second)).student_id == STUDENT


async def test_password_hashing_does_not_block_other_requests() -> None:
    service, _ = student_service()

    def slow_hash(_password: str) -> str:
        time.sleep(0.3)
        return "hash"

    service.auth.passwords.hash = slow_hash  # type: ignore[method-assign, assignment]
    hashing = asyncio.create_task(service.auth.hash_password("x"))
    await asyncio.sleep(0.05)
    assert not hashing.done()
    assert await hashing == "hash"


def test_startup_keeps_retrying_until_the_database_is_ready(
    settings: Settings, probes: dict[str, Probe]
) -> None:
    accounts = Accounts()
    accounts.failures = 2  # The startup attempt and the first retry.
    app = create_app(
        settings,
        dict(probes),
        student_repository=cast(Any, accounts),
        resume_storage=NoStorage(),
    )
    with TestClient(app) as client:
        assert client.get("/health/live").status_code == 200
        assert app.state.student.ready is False
        deadline = time.monotonic() + 5
        while not app.state.student.ready and time.monotonic() < deadline:
            time.sleep(0.05)
        assert app.state.student.ready is True


class Queue:
    def __init__(self, attempts: int = 1) -> None:
        self.job: Job | None = Job("key", "work", {"id": 1}, attempts, "owner")
        self.events: list[str] = []

    async def enqueue(self, kind: str, key: str, payload: dict[str, Any]) -> None: ...

    async def claim(self, kinds: list[str], lease_seconds: int) -> Job | None:
        job, self.job = self.job, None
        return job

    async def extend(self, job: Job, lease_seconds: int) -> bool:
        return True

    async def complete(self, job: Job) -> None:
        self.events.append("complete")

    async def retry(self, job: Job, delay_seconds: float, error: str) -> None:
        self.events.append(f"retry:{error}")

    async def release(self, job: Job) -> None:
        self.events.append("release")

    async def fail(self, job: Job, error: str) -> None:
        self.events.append(f"fail:{error}")


@pytest.mark.parametrize(
    ("attempts", "error", "expected"),
    [
        (1, None, ["complete"]),
        (1, ApplicationError("INTERVIEW_BUSY"), ["retry:INTERVIEW_BUSY"]),
        (MAX_ATTEMPTS, ValueError("private text"), ["told:ValueError", "fail:ValueError"]),
        (MAX_ATTEMPTS + 1, None, ["told:ATTEMPTS_EXHAUSTED", "fail:ATTEMPTS_EXHAUSTED"]),
    ],
)
async def test_worker_outcomes(attempts: int, error: Exception | None, expected: list[str]) -> None:
    queue = Queue(attempts)

    async def run(_payload: dict[str, Any]) -> None:
        if error:
            raise error

    async def failed(_payload: dict[str, Any], code: str) -> None:
        queue.events.append(f"told:{code}")

    worker = JobWorker(queue, {"work": JobHandler(run, failed)})
    assert await worker.run_once() is True
    assert await worker.run_once() is False
    assert queue.events == expected


async def test_shutdown_hands_a_running_job_back() -> None:
    queue = Queue()
    started = asyncio.Event()

    async def run(_payload: dict[str, Any]) -> None:
        started.set()
        await asyncio.sleep(60)

    async def failed(_payload: dict[str, Any], _code: str) -> None:
        raise AssertionError("Shutdown is not a failure")

    worker = JobWorker(queue, {"work": JobHandler(run, failed)})
    worker.start()
    await asyncio.wait_for(started.wait(), 2)
    await worker.stop()
    assert queue.events == ["release"]


async def test_pool_rejects_work_beyond_its_capacity_and_recovers() -> None:
    pool = BoundedPool("test", workers=1, waiting=1)
    gate = threading.Event()
    running = [asyncio.create_task(pool.run(gate.wait, 5)) for _ in range(2)]
    await asyncio.sleep(0.05)
    with pytest.raises(ApplicationError) as busy:
        await pool.run(lambda: None)
    assert busy.value.code == "INTERVIEW_BUSY" and busy.value.retry_after
    gate.set()
    await asyncio.gather(*running)
    assert await pool.run(lambda: "free") == "free"
    pool.close()


def test_metrics_need_a_token_and_expose_no_private_paths(
    settings: Settings, probes: dict[str, Probe]
) -> None:
    with TestClient(create_app(settings, dict(probes))) as client:
        assert client.get("/metrics").status_code == 404
    protected = settings.model_copy(update={"metrics_token": SecretStr("scrape-token")})
    with TestClient(create_app(protected, dict(probes))) as client:
        assert client.get("/metrics").status_code == 404
        client.get("/private/student_secret")
        response = client.get("/metrics", headers={"Authorization": "Bearer scrape-token"})
        assert response.status_code == 200
        assert "careerpilot_requests_total" in response.text
        assert 'route="<unmatched>"' in response.text
        assert "student_secret" not in response.text


def test_remote_speech_uses_the_configured_service(monkeypatch: pytest.MonkeyPatch) -> None:
    captured: dict[str, Any] = {}

    class Response:
        def __enter__(self) -> "Response":
            return self

        def __exit__(self, *args: Any) -> None: ...

        def read(self, _size: int) -> bytes:
            return json.dumps({"text": " spoken words "}).encode()

    class Opener:
        def open(self, request: Any, timeout: int) -> Response:
            captured.update(url=request.full_url, body=request.data, headers=request.headers)
            return Response()

    monkeypatch.setattr(remote_speech.urllib.request, "build_opener", lambda *args: Opener())
    speech = remote_speech.RemoteSpeech("http://speech:8000", "whisper", "key")
    # Hints are user text and must not be able to add form fields.
    result = speech.transcribe(wav_bytes(), "Python\r\n--boundary")
    assert result == {"transcript": "spoken words"}
    assert captured["url"] == "http://speech:8000/v1/audio/transcriptions"
    assert captured["headers"]["Authorization"] == "Bearer key"
    assert b"Python --boundary" in captured["body"] and wav_bytes() in captured["body"]
    with pytest.raises(ApplicationError, match="INTERVIEW_INVALID_AUDIO"):
        speech.transcribe(b"not audio")


def test_production_interviews_need_an_explicit_speech_service() -> None:
    values: dict[str, Any] = {
        "_env_file": None,
        "app_env": "production",
        "mongodb_uri": SecretStr("mongodb://db:27017"),
        "mongodb_database": "careerpilot",
        "neo4j_uri": "bolt+s://graph:7687",
        "neo4j_user": "neo4j",
        "neo4j_password": SecretStr("secret"),
        "cors_origins": ["https://careerpilot.example"],
        "jwt_secret": SecretStr("x" * 32),
        "resume_storage_backend": "mongodb",
    }
    assert Settings(**values).interviews_available is False
    with pytest.raises(ValidationError):
        Settings(**values, interview_enabled=True)
    enabled = Settings(**values, interview_enabled=True, interview_speech_url="http://speech:8000/")
    assert enabled.interviews_available is True
    assert enabled.interview_speech_url == "http://speech:8000"
    assert datetime.now(UTC).tzinfo is UTC


async def test_background_work_keeps_the_request_id_and_reports_where_time_went(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    queue = Queue()
    assert queue.job is not None
    queue.job = replace(queue.job, request_id="request-1")
    pool = BoundedPool("test", workers=1, waiting=1)
    seen: list[str | None] = []

    def slow() -> None:
        seen.append(request_id_context.get())
        with timed("language_model"):
            time.sleep(0.02)

    async def run(_payload: dict[str, Any]) -> None:
        await pool.run(slow)

    async def failed(_payload: dict[str, Any], _code: str) -> None: ...

    worker = JobWorker(queue, {"work": JobHandler(run, failed)})
    lines: list[str] = []
    monkeypatch.setattr(
        worker.logger,
        "handle",
        lambda record: lines.append(JsonFormatter().format(record)),
    )
    monkeypatch.setattr(worker.logger, "isEnabledFor", lambda _level: True)
    await worker.run_once()
    pool.close()
    entry = json.loads(lines[-1])
    assert seen == ["request-1"] and entry["request_id"] == "request-1"
    assert entry["outcome"] == "completed" and entry["waited_ms"]["language_model"] >= 15
    assert request_id_context.get() is None
