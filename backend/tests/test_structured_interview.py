from types import SimpleNamespace
from unittest.mock import AsyncMock

import pytest
from fastapi.testclient import TestClient

from app.core.errors import ApplicationError
from app.main import create_app
from app.modules.interview import structured
from app.modules.student.models import StudentIdentity
from app.modules.student.routes import identity
from tests.test_student import synthetic_docx


def test_project_extraction_is_bounded_and_never_uses_other_sections() -> None:
    text = "Private contact\nProjects\nBuilt a Python API\nEducation\nUniversity\nSkills\nSQL"
    assert structured.project_excerpt(text) == "Built a Python API"
    assert structured.project_excerpt("Education\nNo project section") == ""
    assert len(structured.project_excerpt("Projects\n" + "x" * 3000)) == 1600


@pytest.mark.asyncio
async def test_context_is_scoped_to_owner_and_only_uses_confirmed_skills() -> None:
    owner = "student_" + "a" * 32
    resume = SimpleNamespace(
        active=True,
        status="COMPLETED",
        storage_key="resume_x.docx",
        original_filename="resume.docx",
        media_type="application/vnd.openxmlformats-officedocument.wordprocessingml.document",
        resume_id="resume_" + "b" * 32,
    )
    student = SimpleNamespace(
        profile=AsyncMock(return_value=SimpleNamespace(target_role_id="role_backend")),
        knowledge=SimpleNamespace(
            entity=AsyncMock(
                return_value=SimpleNamespace(id="role_backend", name="Backend Developer")
            ),
            related=AsyncMock(
                return_value=SimpleNamespace(
                    items=[SimpleNamespace(entity=SimpleNamespace(name="SQL"))]
                )
            ),
        ),
        repository=SimpleNamespace(resumes=AsyncMock(return_value=[resume])),
        storage=SimpleNamespace(read=AsyncMock(return_value=synthetic_docx())),
        settings=SimpleNamespace(
            resume_max_bytes=5_000_000, resume_max_pages=20, resume_max_text_chars=200_000
        ),
        evidence=AsyncMock(
            return_value=[
                SimpleNamespace(verification_status="CONFIRMED", skill_name="Python"),
                SimpleNamespace(verification_status="REJECTED", skill_name="SQL"),
            ]
        ),
    )
    result = await structured.context(student, owner)
    student.repository.resumes.assert_awaited_once_with(owner, 50)
    student.evidence.assert_awaited_once_with(owner, resume.resume_id)
    assert result["confirmed_skills"] == ["Python"]
    assert result["role_skills"] == ["SQL"]
    assert result["project_excerpt"] == "Created automated tests with pytest"
    assert "MysteryTool" not in result["project_excerpt"]


@pytest.mark.asyncio
async def test_context_requires_role_and_resume() -> None:
    student = SimpleNamespace(profile=AsyncMock(return_value=SimpleNamespace(target_role_id=None)))
    with pytest.raises(ApplicationError) as exc:
        await structured.context(student, "student")
    assert exc.value.code == "INTERVIEW_ROLE_REQUIRED"
    student.profile.return_value.target_role_id = "role_backend"
    student.knowledge = SimpleNamespace(
        entity=AsyncMock(return_value=SimpleNamespace(id="role_backend", name="Backend"))
    )
    student.repository = SimpleNamespace(resumes=AsyncMock(return_value=[]))
    with pytest.raises(ApplicationError) as exc:
        await structured.context(student, "student")
    assert exc.value.code == "INTERVIEW_RESUME_REQUIRED"


def test_round_order_and_missing_project_fallback(monkeypatch: pytest.MonkeyPatch) -> None:
    ctx = {
        "project_excerpt": "",
        "role_name": "Backend",
        "role_skills": ["SQL"],
        "confirmed_skills": [],
    }
    seen = []
    monkeypatch.setattr(
        structured,
        "ask_model",
        lambda system, data, model: (seen.append(data), f"Could you discuss {data['stage']}?")[1],
    )
    history = []
    for index, stage in enumerate(structured.STAGES):
        result = structured.next_question(ctx, history, "ai", "test")
        assert result["stage"] == stage
        assert result["total_rounds"] == 4
        assert result["round_index"] == (index // 2) + 1
        if index == 2:
            assert "describe a project" in result["question"]
        history.append(
            {
                "stage": stage,
                "question": result["question"],
                "answer": "I built the system and explained my design choices clearly",
            }
        )
    assert structured.next_question(ctx, history, "ai", "test")["done"] is True
    technical_data = next(item for item in seen if item["stage"] == "technical")
    assert technical_data["role_skills"] == ["SQL"]
    assert technical_data["target_skill_focus"] == "SQL"
    assert any(item["stage"] == "final" and item["final_round"] == "ai" for item in seen)
    dsa = structured.next_question(ctx, history[:6], "dsa", "test")
    assert "list of integers" in dsa["question"]
    assert dsa["round_index"] == 4


def test_followup_receives_latest_answer_and_rejects_near_duplicate(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    ctx = {
        "project_excerpt": "Built a FastAPI service",
        "role_name": "Backend Developer",
        "role_skills": ["Python", "SQL"],
        "confirmed_skills": ["Python"],
    }
    captured: list[dict[str, object]] = []
    outputs = iter(
        [
            "What database indexing approach did you use in your FastAPI project?",
            "How did you handle connection pooling under load in FastAPI?",
        ]
    )
    monkeypatch.setattr(
        structured,
        "ask_model",
        lambda system, data, model: (captured.append(data), next(outputs))[1],
    )
    history = [
        {
            "stage": "introduction",
            "question": "Could you introduce yourself?",
            "answer": "I am a backend developer focusing on APIs.",
        },
        {
            "stage": "introduction_followup",
            "question": "Why backend?",
            "answer": "I enjoy designing reliable services and databases.",
        },
        {
            "stage": "project",
            "question": "What database indexing approach did you use in your FastAPI project?",
            "answer": "We used PostgreSQL indexes and Redis caching.",
        },
    ]
    result = structured.next_question(ctx, history, "dsa", "test")
    assert result["stage"] == "project_followup"
    assert result["question"] == "How did you handle connection pooling under load in FastAPI?"
    assert captured[0]["latest_answer"] == "We used PostgreSQL indexes and Redis caching."
    assert len(captured) == 2


def test_short_followup_gets_one_clarification_then_moves_on() -> None:
    history = [
        {"stage": "introduction", "question": "Introduce yourself?", "answer": "Hello"},
        {"stage": "introduction_followup", "question": "Why this role?", "answer": "I like it"},
    ]
    assert structured.valid_history(history)
    assert structured.next_stage(history) == "introduction_followup"
    history.append(
        {"stage": "introduction_followup", "question": "Could you elaborate?", "answer": "Yes"}
    )
    assert structured.valid_history(history)
    assert structured.next_stage(history) == "project"
    assert not structured.valid_history(
        history + [{"stage": "technical", "question": "Q?", "answer": "A"}]
    )


def test_repeated_model_question_is_retried(monkeypatch: pytest.MonkeyPatch) -> None:
    ctx = {"project_excerpt": "", "role_name": "Backend", "role_skills": [], "confirmed_skills": []}
    history = [
        {
            "stage": "introduction",
            "question": "Why this role?",
            "answer": "I enjoy backend development",
        }
    ]
    questions = iter(["Why this role?", "What interests you about backend systems?"])
    monkeypatch.setattr(structured, "ask_model", lambda *args: next(questions))
    result = structured.next_question(ctx, history, "ai", "test")
    assert result["question"] == "What interests you about backend systems?"


def test_structured_routes_require_auth_and_reject_changed_context(
    settings, probes, monkeypatch: pytest.MonkeyPatch
) -> None:
    app = create_app(settings, dict(probes))
    context = {"role_id": "role_backend", "resume_id": "resume_" + "b" * 32}
    monkeypatch.setattr(structured, "context", AsyncMock(return_value=context))
    monkeypatch.setattr(
        structured,
        "next_question",
        lambda *args: {"done": False, "stage": "introduction", "question": "Introduce yourself?"},
    )
    with TestClient(app) as client:
        assert client.get("/api/v1/interview/structured/context").status_code == 401
        app.dependency_overrides[identity] = lambda: StudentIdentity(
            student_id="student_" + "a" * 32
        )
        body = {
            "role_id": "role_backend",
            "resume_id": context["resume_id"],
            "final_round": "dsa",
            "history": [],
        }
        assert (
            client.post("/api/v1/interview/structured/next", json=body).json()["stage"]
            == "introduction"
        )
        assert (
            client.post(
                "/api/v1/interview/structured/next", json={**body, "role_id": "role_other"}
            ).status_code
            == 409
        )
        assert (
            client.post(
                "/api/v1/interview/structured/next",
                json={**body, "history": [{"stage": "technical", "question": "Q?", "answer": "A"}]},
            ).status_code
            == 409
        )
