from datetime import UTC, datetime
from typing import Annotated, Any, Literal
from uuid import uuid4

from fastapi import APIRouter, File, Form, Header, Path, Request, Response, UploadFile
from pydantic import BaseModel, Field
from starlette.concurrency import run_in_threadpool

from app.core.errors import ApplicationError
from app.modules.interview import feedback, service, structured
from app.modules.interview.llm_followups import generate as generate_followup
from app.modules.student.routes import Identity

router = APIRouter(prefix="/interview", tags=["Interview research"])


class EvaluationRequest(BaseModel):
    question_id: str = Field(min_length=1, max_length=100, pattern=r"^[a-z0-9_]+$")
    transcript: str = Field(min_length=1, max_length=20000)
    confirmed_reviewed: Literal[True]


class InterviewTurn(BaseModel):
    question: str = Field(min_length=1, max_length=300)
    answer: str = Field(min_length=1, max_length=4000)


class FollowupRequest(BaseModel):
    question_id: str = Field(min_length=1, max_length=100, pattern=r"^[a-z0-9_]+$")
    confirmed_reviewed: bool
    transcript: str = Field(min_length=1, max_length=4000)
    current_question: str = Field(min_length=1, max_length=300)
    history: list[InterviewTurn] = Field(default_factory=list, max_length=4)


class StructuredTurn(BaseModel):
    stage: structured.Stage
    question: str = Field(min_length=1, max_length=300)
    answer: str = Field(min_length=1, max_length=4000)


class StructuredRequest(BaseModel):
    role_id: str = Field(pattern=r"^role_[a-z0-9_]+$", max_length=120)
    resume_id: str = Field(pattern=r"^resume_[a-f0-9]{32}$")
    final_round: Literal["dsa", "ai"]
    history: list[StructuredTurn] = Field(default_factory=list, max_length=structured.MAX_TURNS)


class StructuredFeedbackRequest(BaseModel):
    role_name: str = Field(min_length=1, max_length=120)
    confirmed_reviewed: Literal[True]
    history: list[StructuredTurn] = Field(min_length=1, max_length=structured.MAX_TURNS)


class SessionCreate(BaseModel):
    role_name: str = Field(min_length=1, max_length=120)


class SessionUpdate(BaseModel):
    status: Literal["in_progress", "completed", "ended_early"]
    turns: list[StructuredTurn] = Field(max_length=structured.MAX_TURNS)


class SessionView(BaseModel):
    session_id: str
    role_name: str
    status: Literal["in_progress", "completed", "ended_early"]
    turns: list[StructuredTurn]
    created_at: datetime
    updated_at: datetime


SessionId = Annotated[str, Path(pattern=r"^interview_[a-f0-9]{32}$")]


@router.post("/sessions", response_model=SessionView, status_code=201)
async def create_session(
    body: SessionCreate, owner: Identity, request: Request, response: Response
) -> SessionView:
    response.headers["Cache-Control"] = "no-store"
    if request.app.state.student.settings.app_env == "production":
        raise ApplicationError("INTERVIEW_UNAVAILABLE")
    now = datetime.now(UTC)
    record = {
        "session_id": "interview_" + uuid4().hex,
        "student_id": owner.student_id,
        "role_name": body.role_name,
        "status": "in_progress",
        "turns": [],
        "created_at": now,
        "updated_at": now,
    }
    await request.app.state.student.repository.create_interview(record)
    return SessionView.model_validate(record)


@router.get("/sessions", response_model=list[SessionView])
async def list_sessions(owner: Identity, request: Request, response: Response) -> list[SessionView]:
    response.headers["Cache-Control"] = "no-store"
    records = await request.app.state.student.repository.interviews(owner.student_id)
    return [SessionView.model_validate(record) for record in records]


@router.put("/sessions/{session_id}", response_model=SessionView)
async def update_session(
    session_id: SessionId,
    body: SessionUpdate,
    owner: Identity,
    request: Request,
    response: Response,
) -> SessionView:
    response.headers["Cache-Control"] = "no-store"
    values = {
        "status": body.status,
        "turns": [turn.model_dump() for turn in body.turns],
        "updated_at": datetime.now(UTC),
    }
    record = await request.app.state.student.repository.update_interview(
        owner.student_id, session_id, values
    )
    if record is None:
        raise ApplicationError("INTERVIEW_SESSION_NOT_FOUND")
    return SessionView.model_validate(record)


@router.delete("/sessions/{session_id}")
async def delete_session(
    session_id: SessionId, owner: Identity, request: Request, response: Response
) -> dict[str, bool]:
    response.headers["Cache-Control"] = "no-store"
    if not await request.app.state.student.repository.delete_interview(
        owner.student_id, session_id
    ):
        raise ApplicationError("INTERVIEW_SESSION_NOT_FOUND")
    return {"deleted": True}


@router.get("/questions")
async def questions(owner: Identity, request: Request, response: Response) -> list[dict[str, str]]:
    response.headers["Cache-Control"] = "no-store"
    if request.app.state.student.settings.app_env == "production":
        raise ApplicationError("INTERVIEW_UNAVAILABLE")
    return await run_in_threadpool(service.questions)


@router.post("/transcribe")
async def transcribe(
    owner: Identity,
    request: Request,
    response: Response,
    file: Annotated[UploadFile, File()],
    hints: Annotated[str, Form(max_length=500)] = "",
    mode: Annotated[Literal["final", "preview"], Form()] = "final",
    content_length: Annotated[int | None, Header(ge=0)] = None,
) -> dict[str, str]:
    response.headers["Cache-Control"] = "no-store"
    if request.app.state.student.settings.app_env == "production":
        raise ApplicationError("INTERVIEW_UNAVAILABLE")
    if content_length is not None and content_length > service.MAX_BYTES + 100_000:
        raise ApplicationError("INTERVIEW_AUDIO_TOO_LARGE")
    content = await file.read(service.MAX_BYTES + 1)
    if mode == "preview":
        return await run_in_threadpool(service.transcribe, content, hints, "preview")
    return await run_in_threadpool(service.transcribe, content, hints)


@router.post("/evaluate")
async def evaluate(
    body: EvaluationRequest, owner: Identity, request: Request, response: Response
) -> dict[str, Any]:
    response.headers["Cache-Control"] = "no-store"
    if request.app.state.student.settings.app_env == "production":
        raise ApplicationError("INTERVIEW_UNAVAILABLE")
    if not body.transcript.strip():
        raise ApplicationError("INTERVIEW_INVALID_AUDIO")
    return await run_in_threadpool(service.evaluate, body.question_id, body.transcript)


@router.post("/follow-up")
async def follow_up(
    body: FollowupRequest, owner: Identity, request: Request, response: Response
) -> dict[str, str]:
    response.headers["Cache-Control"] = "no-store"
    if request.app.state.student.settings.app_env == "production":
        raise ApplicationError("INTERVIEW_UNAVAILABLE")
    if not body.transcript.strip():
        raise ApplicationError("INTERVIEW_INVALID_AUDIO")
    return await run_in_threadpool(
        generate_followup,
        body.question_id,
        body.transcript,
        body.current_question,
        [turn.model_dump() for turn in body.history],
        request.app.state.student.settings.interview_llm_model,
    )


@router.get("/structured/context")
async def structured_context(
    owner: Identity, request: Request, response: Response
) -> dict[str, Any]:
    response.headers["Cache-Control"] = "no-store"
    student = request.app.state.student
    if student.settings.app_env == "production":
        raise ApplicationError("INTERVIEW_UNAVAILABLE")
    return await structured.context(student, owner.student_id)


@router.post("/structured/next")
async def structured_next(
    body: StructuredRequest, owner: Identity, request: Request, response: Response
) -> dict[str, Any]:
    response.headers["Cache-Control"] = "no-store"
    student = request.app.state.student
    if student.settings.app_env == "production":
        raise ApplicationError("INTERVIEW_UNAVAILABLE")
    if not structured.valid_history([turn.model_dump() for turn in body.history]):
        raise ApplicationError("INTERVIEW_CONTEXT_CHANGED")
    ctx = await structured.context(student, owner.student_id)
    if ctx["role_id"] != body.role_id or ctx["resume_id"] != body.resume_id:
        raise ApplicationError("INTERVIEW_CONTEXT_CHANGED")
    return await run_in_threadpool(
        structured.next_question,
        ctx,
        [turn.model_dump() for turn in body.history],
        body.final_round,
        student.settings.interview_llm_model,
    )


@router.post("/structured/feedback")
async def structured_feedback(
    body: StructuredFeedbackRequest,
    owner: Identity,
    request: Request,
    response: Response,
) -> dict[str, Any]:
    response.headers["Cache-Control"] = "no-store"
    student = request.app.state.student
    if student.settings.app_env == "production":
        raise ApplicationError("INTERVIEW_UNAVAILABLE")
    history = [turn.model_dump() for turn in body.history]
    return await run_in_threadpool(
        feedback.evaluate, body.role_name, history, student.settings.interview_llm_model
    )
