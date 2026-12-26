"""Guarantees that only a real MongoDB can prove: uniqueness, leases, atomic updates, GridFS."""

import asyncio
import os
import re
import time
from collections.abc import AsyncIterator, Iterator
from concurrent.futures import ThreadPoolExecutor
from datetime import UTC, datetime, timedelta
from email import message_from_bytes, policy
from pathlib import Path
from typing import Any
from uuid import uuid4

import pytest
from fastapi.testclient import TestClient
from pymongo import MongoClient

from app.core.config import Settings
from app.core.errors import ApplicationError
from app.infrastructure.bookmarks import MongoBookmarkRepository
from app.infrastructure.company import MongoAnswerRepository, MongoCompanyGuideRepository
from app.infrastructure.interview import MongoInterviewRepository
from app.infrastructure.jobs import MongoJobQueue
from app.infrastructure.migrations import MIGRATIONS, migrate
from app.infrastructure.mongodb import MongoDBAdapter
from app.infrastructure.resume_storage import GridFSResumeStorage
from app.infrastructure.security import MongoSecurityStore
from app.main import create_app
from app.modules.interview import feedback, structured
from tests.test_student import synthetic_pdf
from tests.test_student_integration import authorization, phase3_settings, register, seed_graph

pytestmark = [
    pytest.mark.integration,
    pytest.mark.skipif(
        os.environ.get("CP_RUN_INTEGRATION") != "1",
        reason="Opt-in isolated databases required; see README",
    ),
]


@pytest.fixture
async def adapter() -> AsyncIterator[MongoDBAdapter]:
    """A database of its own, so migrations always run from an empty state."""
    settings = phase3_settings().model_copy(
        update={"mongodb_database": f"careerpilot_test_{uuid4().hex[:12]}"}
    )
    value = MongoDBAdapter(settings)
    await value.start()
    try:
        yield value
    finally:
        assert value.client is not None
        await value.client.drop_database(settings.mongodb_database)
        await value.close()


@pytest.fixture
def own_database() -> Iterator[Settings]:
    """Keep a backend sharing the test server from claiming this test's background jobs."""
    settings = phase3_settings().model_copy(
        update={"mongodb_database": f"careerpilot_test_{uuid4().hex[:12]}"}
    )
    yield settings
    with MongoClient[dict[str, Any]](settings.mongodb_uri.get_secret_value()) as client:
        client.drop_database(settings.mongodb_database)


def upload(client: TestClient, headers: dict[str, str], content: bytes) -> Any:
    return client.post(
        "/api/v1/student/resumes",
        headers=headers,
        files={"file": ("resume.pdf", content, "application/pdf")},
    )


@pytest.mark.parametrize("backend", ["local", "mongodb"])
def test_resume_lifecycle_with_each_storage_backend(backend: str) -> None:
    asyncio.run(seed_graph())
    settings = phase3_settings().model_copy(update={"resume_storage_backend": backend})
    with TestClient(create_app(settings)) as client:
        assert client.get("/health/ready").status_code == 200
        owner = authorization(register(client, f"{uuid4().hex}@example.test", "Owner"))
        client.cookies.clear()
        first = upload(client, owner, synthetic_pdf())
        assert first.status_code == 200, first.text
        assert first.json()["uploaded_at"].endswith("Z")
        path = f"/api/v1/student/resumes/{first.json()['resume_id']}"
        assert client.post(f"{path}/process", headers=owner).status_code == 200

        # An unreadable resume must not replace the one that works.
        assert upload(client, owner, b"%PDF-broken").status_code == 422
        listed = client.get("/api/v1/student/resumes", headers=owner).json()
        assert [item["active"] for item in listed] == [False, True]

        assert client.delete(path, headers=owner).status_code == 204
        again = upload(client, owner, synthetic_pdf())
        assert again.status_code == 200, again.text
        assert again.json()["duplicate"] is False and again.json()["active"] is True
        assert again.json()["resume_id"] != first.json()["resume_id"]


def test_accounts_are_unique_and_sign_out_revokes_the_token() -> None:
    email = f"{uuid4().hex}@example.test"
    with TestClient(create_app(phase3_settings())) as client:
        token = register(client, email, "Owner")
        client.cookies.clear()
        duplicate = client.post(
            "/api/v1/auth/register",
            json={"email": email, "password": "another-password", "display_name": "Copy"},
        )
        assert duplicate.status_code == 409
        headers = authorization(token)
        assert client.get("/api/v1/student/profile", headers=headers).status_code == 200
        assert client.post("/api/v1/auth/logout", headers=headers).status_code == 200
        assert client.get("/api/v1/student/profile", headers=headers).status_code == 401


def test_repeated_wrong_passwords_are_limited() -> None:
    settings = phase3_settings().model_copy(update={"login_max_attempts": 3})
    body = {"email": f"{uuid4().hex}@example.test", "password": "wrong-password"}
    with TestClient(create_app(settings)) as client:
        codes = [client.post("/api/v1/auth/token", json=body).status_code for _ in range(4)]
        assert codes == [401, 401, 401, 429]
        limited = client.post("/api/v1/auth/token", json=body)
        assert int(limited.headers["Retry-After"]) > 0


async def test_only_scored_interviews_about_a_skill_are_evidence(adapter: MongoDBAdapter) -> None:
    repository = MongoInterviewRepository(adapter)
    owner, now = "student_" + "a" * 32, datetime.now(UTC)
    tested = [{"stage": "technical", "question": "q", "answer": "a", "skill_id": "skill_sql"}]
    ready = {"status": "ready", "request_id": "r", "result": {"categories": []}}

    async def save(name: str, days_ago: int, **changes: Any) -> None:
        record = {"student_id": owner, "session_id": name, "turns": tested, "feedback": ready}
        await repository.create({**record, "created_at": now - timedelta(days=days_ago), **changes})

    await save("older", 2)
    await save("newer", 1)
    await save("waiting", 0, feedback={"status": "queued", "request_id": "r"})
    await save("general", 0, turns=[{"stage": "technical", "question": "q", "answer": "a"}])
    await save("someone_else", 0, student_id="student_" + "b" * 32)
    found = await repository.scored(owner)
    assert [item["session_id"] for item in found] == ["newer", "older"]
    assert found[0]["turns"] == [{"skill_id": "skill_sql"}]  # Answers are not loaded.
    assert await repository.delete(owner, "newer")
    assert [item["session_id"] for item in await repository.scored(owner)] == ["older"]


async def test_a_company_guide_is_started_once_until_it_fails_or_expires(
    adapter: MongoDBAdapter,
) -> None:
    await migrate(adapter.database())
    guides = MongoCompanyGuideRepository(adapter)

    def guide(request: str, minutes: int = 60) -> dict[str, Any]:
        expires = datetime.now(UTC) + timedelta(minutes=minutes)
        return {"_id": "g", "request_id": request, "status": "queued", "expires_at": expires}

    started = await asyncio.gather(*(guides.start(guide(str(n))) for n in range(5)))
    assert started.count(True) == 1
    first = await guides.get("g")
    assert first is not None
    await guides.finish("g", "someone else", {"status": "ready"})
    assert (await guides.get("g") or {})["status"] == "queued"
    await guides.finish("g", first["request_id"], {"status": "failed"})
    assert await guides.start(guide("again", minutes=-1))
    assert await guides.get("g") is None
    assert await guides.start(guide("fresh"))
    await guides.finish("g", "fresh", {"status": "ready"})
    assert not await guides.start(guide("late"), "someone else")
    assert await guides.start(guide("newer"), "fresh")

    now = datetime.now(UTC)
    saved = {"_id": "s", "searched_at": now, "expires_at": now + timedelta(1), "pages": []}
    assert await guides.pages("s", now - timedelta(1)) is None
    await guides.save_pages(saved)
    assert await guides.pages("s", now - timedelta(1)) == []
    assert await guides.pages("s", now + timedelta(1)) is None
    used = await asyncio.gather(*(guides.spend("2026-12") for _ in range(5)))
    assert sorted(used) == [1, 2, 3, 4, 5]

    answers = MongoAnswerRepository(adapter)
    assert await answers.get("a") is None
    await answers.save({"_id": "a", "hint": "h"})
    assert await answers.get("a") == {"_id": "a", "hint": "h"}


async def test_bookmarks_are_saved_once_and_kept_per_student(adapter: MongoDBAdapter) -> None:
    await migrate(adapter.database())
    bookmarks = MongoBookmarkRepository(adapter)
    owner, other = "student_" + "a" * 32, "student_" + "b" * 32
    await bookmarks.save(owner, "resource_python")
    first = await bookmarks.saved(owner)
    await bookmarks.save(owner, "resource_python")
    assert await bookmarks.saved(owner) == first and list(first) == ["resource_python"]
    assert await bookmarks.saved(other) == {}
    await bookmarks.remove(owner, "resource_python")
    assert await bookmarks.saved(owner) == {}


def test_interview_and_background_feedback_end_to_end(
    monkeypatch: pytest.MonkeyPatch, own_database: Settings
) -> None:
    asyncio.run(seed_graph())
    monkeypatch.setattr(
        structured, "ask_model", lambda _system, data, _model: f"Discuss {data['stage']}?"
    )
    monkeypatch.setattr(
        feedback, "evaluate", lambda role, turns, *_: {"role": role, "turns": len(turns)}
    )
    with TestClient(create_app(own_database)) as client:
        owner = authorization(register(client, f"{uuid4().hex}@example.test", "Owner"))
        client.cookies.clear()
        role = "role_backend_developer"
        assert (
            client.put(
                "/api/v1/student/profile", headers=owner, json={"target_role_id": role}
            ).status_code
            == 200
        )
        resume = upload(client, owner, synthetic_pdf()).json()["resume_id"]
        started = client.post(
            "/api/v1/interview/sessions",
            headers=owner,
            json={"role_id": role, "resume_id": resume, "final_round": "dsa"},
        )
        assert started.status_code == 201, started.text
        path = f"/api/v1/interview/sessions/{started.json()['session_id']}"
        answered: Any = None
        for index in range(len(structured.STAGES)):
            answered = client.post(
                f"{path}/answers",
                headers=owner,
                json={
                    "turn_index": index,
                    "answer": "I designed the service and tested every important failure path",
                },
            )
            assert answered.status_code == 200, answered.text
        assert answered.json()["status"] == "completed"
        queued = client.post(f"{path}/feedback", headers=owner, json={"confirmed_reviewed": True})
        assert queued.status_code == 202
        deadline = time.monotonic() + 15
        value: dict[str, Any] = {}
        while time.monotonic() < deadline:
            value = client.get(path, headers=owner).json()["feedback"]
            if value["status"] != "queued":
                break
            time.sleep(0.2)
        assert value["status"] == "ready", value
        assert value["result"]["turns"] == len(structured.STAGES)


async def test_migrations_repair_old_data_and_can_run_twice(adapter: MongoDBAdapter) -> None:
    database = adapter.database()
    resume_id = "resume_" + "d" * 32
    await database.resumes.insert_one(
        {
            "resume_id": resume_id,
            "student_id": "s",
            "version": 1,
            "status": "DELETED",
            "content_hash": "e" * 64,
        }
    )
    await asyncio.gather(migrate(database), migrate(database))
    await migrate(database)
    assert await database.schema_migrations.count_documents({}) == len(MIGRATIONS)
    stored = await database.resumes.find_one({"resume_id": resume_id})
    assert stored["content_hash"] == f"deleted:{resume_id}"
    indexes = await database.student_accounts.index_information()
    assert any(value.get("unique") and value["key"] == [("email", 1)] for value in indexes.values())


async def test_jobs_are_exclusive_and_recover_from_a_dead_worker(adapter: MongoDBAdapter) -> None:
    await migrate(adapter.database())
    queue = MongoJobQueue(adapter)
    for _ in range(3):
        await queue.enqueue("work", "one", {"id": 1})
    claims = await asyncio.gather(*(queue.claim(["work"], 60) for _ in range(8)))
    claimed = [job for job in claims if job]
    assert len(claimed) == 1
    dead = claimed[0]

    expired = datetime.now(UTC) - timedelta(seconds=1)
    await adapter.database().jobs.update_one({}, {"$set": {"available_at": expired}})
    replacement = await queue.claim(["work"], 60)
    assert replacement is not None and replacement.attempts == 2
    # The first worker wakes up late and must not be able to change the job.
    assert await queue.extend(dead, 60) is False
    await queue.complete(dead)
    assert (await adapter.database().jobs.find_one({}))["state"] == "running"
    await queue.complete(replacement)
    assert await queue.claim(["work"], 60) is None


async def test_counters_and_session_versions_are_atomic(adapter: MongoDBAdapter) -> None:
    await migrate(adapter.database())
    store = MongoSecurityStore(adapter)
    expires = datetime.now(UTC) + timedelta(minutes=5)
    counts = await asyncio.gather(*(store.hit("key", expires) for _ in range(10)))
    assert sorted(counts) == list(range(1, 11))

    sessions = MongoInterviewRepository(adapter)
    legacy = {"student_id": "s", "session_id": "i", "turns": [], "updated_at": expires}
    await sessions.create(legacy)
    record = await sessions.get("s", "i")
    assert record is not None
    results = await asyncio.gather(
        *(sessions.replace_if(record, {"turns": [index]}) for index in range(5))
    )
    assert sum(result is not None for result in results) == 1


async def test_gridfs_round_trip_and_missing_files(adapter: MongoDBAdapter) -> None:
    storage = GridFSResumeStorage(adapter)
    content = os.urandom(700_000)  # Spans several chunks.
    await storage.save("resume_a.pdf", content)
    assert await storage.read("resume_a.pdf") == content
    await storage.delete("resume_a.pdf")
    await storage.delete("resume_a.pdf")
    with pytest.raises(FileNotFoundError):
        await storage.read("resume_a.pdf")


async def test_closed_database_reports_unavailable() -> None:
    with pytest.raises(ApplicationError, match="DEPENDENCY_UNAVAILABLE"):
        await MongoSecurityStore(MongoDBAdapter(phase3_settings())).is_revoked("token")


def reset_token(folder: Path) -> str:
    deadline = time.monotonic() + 15
    while time.monotonic() < deadline:
        for path in folder.glob("*.eml"):
            message = message_from_bytes(path.read_bytes(), policy=policy.default)
            found = re.search(r"#reset=(\S+)", message.get_content())
            assert found
            return found[1]
        time.sleep(0.1)
    raise AssertionError("no reset email arrived")


def test_password_change_and_emailed_reset(own_database: Settings, tmp_path: Path) -> None:
    settings = own_database.model_copy(update={"mail_folder": tmp_path})
    email = f"{uuid4().hex}@example.test"
    profile = "/api/v1/student/profile"
    with TestClient(create_app(settings)) as client:
        first = authorization(register(client, email, "Owner"))
        client.cookies.clear()
        changed = client.put(
            "/api/v1/auth/password",
            headers=first,
            json={
                "current_password": "synthetic-test-password",
                "new_password": "a-second-test-password",
            },
        )
        assert changed.status_code == 200, changed.text
        client.cookies.clear()
        assert client.get(profile, headers=first).status_code == 401
        second = authorization(changed.json()["access_token"])
        assert client.get(profile, headers=second).status_code == 200

        forgot = client.post("/api/v1/auth/password/forgot", json={"email": email.upper()})
        assert forgot.status_code == 202
        body = {"token": reset_token(tmp_path), "new_password": "a-third-test-password"}

        # Two people opening one link at the same moment: exactly one may use it.
        with ThreadPoolExecutor(2) as pool:
            replies = list(
                pool.map(lambda _: client.post("/api/v1/auth/password/reset", json=body), range(2))
            )
        assert sorted(reply.status_code for reply in replies) == [200, 400]
        client.cookies.clear()
        assert client.get(profile, headers=second).status_code == 401
        login = {"email": email, "password": "a-third-test-password"}
        assert client.post("/api/v1/auth/token", json=login).status_code == 200
