from copy import deepcopy
from types import SimpleNamespace
from typing import Any
from unittest.mock import AsyncMock

import pytest
from fastapi.testclient import TestClient

from app.infrastructure.student import MongoStudentRepository
from app.main import create_app
from app.modules.student.models import StudentIdentity
from app.modules.student.routes import identity


def test_history_is_owner_scoped_and_can_be_deleted(settings, probes) -> None:
    app = create_app(settings, dict(probes))
    records: dict[str, dict[str, Any]] = {}

    class FakeRepository:
        async def create_interview(self, record: dict[str, Any]) -> None:
            records[record["session_id"]] = deepcopy(record)

        async def update_interview(
            self, student_id: str, session_id: str, values: dict[str, Any]
        ) -> dict[str, Any] | None:
            record = records.get(session_id)
            if not record or record["student_id"] != student_id:
                return None
            record.update(values)
            return deepcopy(record)

        async def interviews(self, student_id: str) -> list[dict[str, Any]]:
            return [
                deepcopy(value) for value in records.values() if value["student_id"] == student_id
            ]

        async def delete_interview(self, student_id: str, session_id: str) -> bool:
            if session_id not in records or records[session_id]["student_id"] != student_id:
                return False
            del records[session_id]
            return True

    with TestClient(app) as client:
        assert client.get("/api/v1/interview/sessions").status_code == 401
        app.state.student.repository = FakeRepository()
        app.dependency_overrides[identity] = lambda: StudentIdentity(
            student_id="student_" + "a" * 32
        )
        response = client.post(
            "/api/v1/interview/sessions", json={"role_name": "Backend Developer"}
        )
        assert response.status_code == 201
        session_id = response.json()["session_id"]
        assert "student_id" not in response.json()
        turns = [
            {"stage": "introduction", "question": "Introduce yourself?", "answer": "I build APIs."}
        ]
        path = f"/api/v1/interview/sessions/{session_id}"
        assert client.put(path, json={"status": "ended_early", "turns": turns}).status_code == 200
        assert client.get("/api/v1/interview/sessions").json()[0]["turns"] == turns
        app.dependency_overrides[identity] = lambda: StudentIdentity(
            student_id="student_" + "b" * 32
        )
        assert client.get("/api/v1/interview/sessions").json() == []
        assert client.put(path, json={"status": "completed", "turns": []}).status_code == 404
        assert client.delete(path).status_code == 404
        app.dependency_overrides[identity] = lambda: StudentIdentity(
            student_id="student_" + "a" * 32
        )
        assert client.delete(path).status_code == 200
        assert client.get("/api/v1/interview/sessions").json() == []


@pytest.mark.asyncio
async def test_database_update_and_delete_filter_by_owner() -> None:
    collection = SimpleNamespace(
        find_one_and_update=AsyncMock(return_value=None),
        delete_one=AsyncMock(return_value=SimpleNamespace(deleted_count=0)),
    )
    repository = MongoStudentRepository(SimpleNamespace())
    repository.database = lambda: SimpleNamespace(interview_sessions=collection)  # type: ignore[method-assign]
    assert await repository.update_interview("student_a", "interview_a", {"turns": []}) is None
    assert collection.find_one_and_update.await_args.args[0] == {
        "student_id": "student_a",
        "session_id": "interview_a",
    }
    assert not await repository.delete_interview("student_a", "interview_a")
    collection.delete_one.assert_awaited_once_with(
        {"student_id": "student_a", "session_id": "interview_a"}
    )
