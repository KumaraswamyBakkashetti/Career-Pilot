from datetime import datetime
from typing import Annotated, Any, Literal, Self

from fastapi import APIRouter, Depends, File, Form, Header, Path, Request, UploadFile
from pydantic import BaseModel, Field, model_validator
from starlette.concurrency import run_in_threadpool

from app.core.errors import ApplicationError
from app.modules.interview import service, structured
from app.modules.interview.llm_followups import generate as generate_followup
from app.modules.interview.runtime import InterviewRuntime
from app.modules.interview.sessions import InterviewSessions
from app.modules.student.routes import Identity


def runtime(request: Request) -> InterviewRuntime:
    result: InterviewRuntime = request.app.state.interviews
    return result


def enabled_runtime(value: Annotated[InterviewRuntime, Depends(runtime)]) -> InterviewRuntime:
    if not value.enabled:
        raise ApplicationError("INTERVIEW_UNAVAILABLE")
    return value


def sessions(value: Annotated[InterviewRuntime, Depends(runtime)]) -> InterviewSessions:
    return value.sessions


def enabled_sessions(
    value: Annotated[InterviewRuntime, Depends(enabled_runtime)],
) -> InterviewSessions:
    return value.sessions


Runtime = Annotated[InterviewRuntime, Depends(enabled_runtime)]
# History stays readable and deletable even while new interviews are switched off.
History = Annotated[InterviewSessions, Depends(sessions)]
Sessions = Annotated[InterviewSessions, Depends(enabled_sessions)]

router = APIRouter(prefix="/interview", tags=["Interview practice"])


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
    skill_name: str | None = None


CustomQuestion = Annotated[str, Field(min_length=5, max_length=270, pattern=r"\S")]


class SessionCreate(BaseModel):
    role_id: str = Field(pattern=r"^role_[a-z0-9_]+$", max_length=120)
    resume_id: str = Field(pattern=r"^resume_[a-f0-9]{32}$")
    final_round: Literal["dsa", "ai"]
    # The skill the technical round should test. Left out, the server chooses one.
    skill_id: str | None = Field(default=None, pattern=r"^skill_[a-z0-9_]+$", max_length=120)
    interview_type: structured.InterviewType = "full"
    custom_questions: list[CustomQuestion] = Field(
        default_factory=list, max_length=structured.MAX_CUSTOM
    )

    @model_validator(mode="after")
    def questions_match_type(self) -> Self:
        if (self.interview_type == "custom") != bool(self.custom_questions):
            raise ValueError("Only a custom interview has custom questions, and it needs one")
        return self


Answer = Annotated[str, Field(min_length=1, max_length=4000, pattern=r"\S")]


class SessionAnswer(BaseModel):
    turn_index: int = Field(ge=0, lt=structured.MAX_TURNS)
    answer: Answer


class SessionFinish(BaseModel):
    turn_index: int | None = Field(default=None, ge=0, lt=structured.MAX_TURNS)
    answer: Answer | None = None


class SessionCorrection(BaseModel):
    answers: list[Answer] = Field(min_length=1, max_length=structured.MAX_TURNS)


class FeedbackRequest(BaseModel):
    confirmed_reviewed: Literal[True]
    regenerate: bool = False


class QuestionView(BaseModel):
    stage: structured.Stage
    question: str
    round_index: int
    total_rounds: int
    round_title: str
    focus: str | None


class FeedbackView(BaseModel):
    status: Literal["queued", "ready", "failed"]
    result: dict[str, Any] | None = None
    error: str | None = None


class SessionView(BaseModel):
    session_id: str
    role_name: str
    interview_type: structured.InterviewType = "full"
    status: Literal["in_progress", "completed", "ended_early"]
    turns: list[StructuredTurn]
    current: QuestionView | None = None
    feedback: FeedbackView | None = None
    created_at: datetime
    updated_at: datetime


SessionId = Annotated[str, Path(pattern=r"^interview_[a-f0-9]{32}$")]


@router.post("/sessions", response_model=SessionView, status_code=201)
async def create_session(body: SessionCreate, owner: Identity, value: Sessions) -> SessionView:
    return SessionView.model_validate(
        await value.start(
            owner.student_id,
            body.role_id,
            body.resume_id,
            body.final_round,
            body.skill_id,
            body.interview_type,
            body.custom_questions,
        )
    )


@router.get("/sessions", response_model=list[SessionView])
async def list_sessions(owner: Identity, value: History) -> list[SessionView]:
    return [SessionView.model_validate(item) for item in await value.recent(owner.student_id)]


@router.get("/sessions/{session_id}", response_model=SessionView)
async def get_session(session_id: SessionId, owner: Identity, value: History) -> SessionView:
    return SessionView.model_validate(await value.get(owner.student_id, session_id))


@router.post("/sessions/{session_id}/answers", response_model=SessionView)
async def answer_question(
    session_id: SessionId, body: SessionAnswer, owner: Identity, value: Sessions
) -> SessionView:
    return SessionView.model_validate(
        await value.answer(owner.student_id, session_id, body.turn_index, body.answer)
    )


@router.post("/sessions/{session_id}/finish", response_model=SessionView)
async def finish_session(
    session_id: SessionId, body: SessionFinish, owner: Identity, value: History
) -> SessionView:
    return SessionView.model_validate(
        await value.finish(owner.student_id, session_id, body.turn_index, body.answer)
    )


@router.put("/sessions/{session_id}/transcript", response_model=SessionView)
async def correct_transcript(
    session_id: SessionId, body: SessionCorrection, owner: Identity, value: History
) -> SessionView:
    return SessionView.model_validate(
        await value.correct(owner.student_id, session_id, body.answers)
    )


@router.post("/sessions/{session_id}/feedback", response_model=SessionView, status_code=202)
async def request_feedback(
    session_id: SessionId, body: FeedbackRequest, owner: Identity, value: Sessions
) -> SessionView:
    return SessionView.model_validate(
        await value.request_feedback(owner.student_id, session_id, body.regenerate)
    )


@router.delete("/sessions/{session_id}")
async def delete_session(session_id: SessionId, owner: Identity, value: History) -> dict[str, bool]:
    await value.delete(owner.student_id, session_id)
    return {"deleted": True}


@router.get("/questions")
async def questions(owner: Identity, value: Runtime) -> list[dict[str, str]]:
    return await run_in_threadpool(service.questions)


@router.get("/speech")
async def speech_ready(owner: Identity, value: Runtime) -> dict[str, bool]:
    return await value.warm_speech()


@router.post("/transcribe")
async def transcribe(
    owner: Identity,
    value: Runtime,
    file: Annotated[UploadFile, File()],
    hints: Annotated[str, Form(max_length=500)] = "",
    mode: Annotated[Literal["final", "preview"], Form()] = "final",
    content_length: Annotated[int | None, Header(ge=0)] = None,
) -> dict[str, str]:
    if content_length is not None and content_length > service.MAX_BYTES + 100_000:
        raise ApplicationError("INTERVIEW_AUDIO_TOO_LARGE")
    return await value.transcribe(await file.read(service.MAX_BYTES + 1), hints, mode)


@router.post("/evaluate")
async def evaluate(body: EvaluationRequest, owner: Identity, value: Runtime) -> dict[str, Any]:
    if not body.transcript.strip():
        raise ApplicationError("INTERVIEW_INVALID_AUDIO")
    return await value.speech_pool.run(service.evaluate, body.question_id, body.transcript)


@router.post("/follow-up")
async def follow_up(body: FollowupRequest, owner: Identity, value: Runtime) -> dict[str, str]:
    if not body.transcript.strip():
        raise ApplicationError("INTERVIEW_INVALID_AUDIO")
    return await value.llm_pool.run(
        generate_followup,
        body.question_id,
        body.transcript,
        body.current_question,
        [turn.model_dump() for turn in body.history],
        value.model,
    )


@router.get("/structured/context")
async def structured_context(owner: Identity, value: Runtime) -> dict[str, Any]:
    return await structured.context(value.student, owner.student_id)
