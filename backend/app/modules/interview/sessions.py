"""Server-owned interview sessions.

The server records which question was asked and when a round ends. Clients only submit
answers, and may later correct transcription mistakes in those answers.
"""

from datetime import UTC, datetime
from typing import Any, Literal
from uuid import uuid4

from app.application.jobs import JobQueue
from app.core.errors import ApplicationError
from app.core.workpool import BoundedPool
from app.modules.interview import feedback, structured
from app.modules.interview.llm import LanguageModel
from app.modules.interview.repository import InterviewRepository
from app.modules.student.service import StudentService

FEEDBACK_JOB = "interview_feedback"
CONFLICT_RETRIES = 3

Record = dict[str, Any]


class InterviewSessions:
    def __init__(
        self,
        repository: InterviewRepository,
        student: StudentService,
        queue: JobQueue,
        model: LanguageModel,
        pool: BoundedPool,
    ) -> None:
        self.repository = repository
        self.student = student
        self.queue = queue
        self.model = model
        self.pool = pool

    async def get(self, student_id: str, session_id: str) -> Record:
        record = await self.repository.get(student_id, session_id)
        if record is None:
            raise ApplicationError("INTERVIEW_SESSION_NOT_FOUND")
        return record

    async def recent(self, student_id: str) -> list[Record]:
        return await self.repository.recent(student_id)

    async def scored(self, student_id: str) -> list[Record]:
        return await self.repository.scored(student_id)

    async def delete(self, student_id: str, session_id: str) -> None:
        if not await self.repository.delete(student_id, session_id):
            raise ApplicationError("INTERVIEW_SESSION_NOT_FOUND")

    async def start(
        self,
        student_id: str,
        role_id: str,
        resume_id: str,
        final_round: Literal["dsa", "ai"],
        skill_id: str | None = None,
        interview_type: structured.InterviewType = "full",
        custom_questions: list[str] | None = None,
    ) -> Record:
        context = await structured.context(self.student, student_id)
        if context["role_id"] != role_id or context["resume_id"] != resume_id:
            raise ApplicationError("INTERVIEW_CONTEXT_CHANGED")
        if skill_id is not None:
            names = {skill["id"]: skill["name"] for skill in context["skills"]}
            if skill_id not in names:
                raise ApplicationError("SKILL_NOT_FOUND")
            context["focus_skill"] = names[skill_id]
        questions = custom_questions or []
        context["interview_type"] = interview_type
        context["custom_questions"] = questions
        context["asked_before"] = [
            turn["question"]
            for session in await self.repository.recent(student_id)
            for turn in reversed(session["turns"])
        ]
        now = datetime.now(UTC)
        record: Record = {
            "session_id": "interview_" + uuid4().hex,
            "student_id": student_id,
            "role_name": context["role_name"],
            "resume_id": resume_id,
            "final_round": final_round,
            "interview_type": interview_type,
            "rounds": list(structured.rounds(structured.outline(interview_type, len(questions)))),
            "status": "in_progress",
            "turns": [],
            "current": None,
            "context": context,
            "feedback": None,
            "version": 1,
            "created_at": now,
            "updated_at": now,
        }
        # Usually a written question, but a skill without one needs the model.
        record["current"] = await self.pool.run(
            structured.next_question, context, [], final_round, self.model
        )
        await self.repository.create(record)
        return record

    async def answer(
        self, student_id: str, session_id: str, turn_index: int, answer: str
    ) -> Record:
        """Save the answer first, then prepare the next question.

        Repeating a request is safe: a saved answer is recognised, so a client can retry
        after a timeout or a model failure without duplicating a turn.
        """
        for _ in range(CONFLICT_RETRIES):
            record = await self.get(student_id, session_id)
            turns = record["turns"]
            if turn_index == len(turns) - 1 and turns[turn_index]["answer"] == answer:
                return await self._prepare_question(record)
            current = record.get("current")
            if turn_index != len(turns) or not current or record["status"] != "in_progress":
                raise ApplicationError("INTERVIEW_STATE_CHANGED")
            saved = await self.repository.replace_if(
                record, {"turns": [*turns, self._turn(current, answer)], "current": None}
            )
            if saved is not None:
                return await self._prepare_question(saved)
        raise ApplicationError("INTERVIEW_STATE_CHANGED")

    async def finish(
        self, student_id: str, session_id: str, turn_index: int | None, answer: str | None
    ) -> Record:
        for _ in range(CONFLICT_RETRIES):
            record = await self.get(student_id, session_id)
            if record["status"] != "in_progress":
                return record
            turns = record["turns"]
            current = record.get("current")
            if answer is not None and turn_index == len(turns) and current:
                turns = [*turns, self._turn(current, answer)]
            saved = await self.repository.replace_if(
                record,
                {"turns": turns, "current": None, "context": None, "status": "ended_early"},
            )
            if saved is not None:
                return saved
        raise ApplicationError("INTERVIEW_STATE_CHANGED")

    async def correct(self, student_id: str, session_id: str, answers: list[str]) -> Record:
        """Fix transcription mistakes. Questions, stages and the number of turns are fixed."""
        for _ in range(CONFLICT_RETRIES):
            record = await self.get(student_id, session_id)
            if len(answers) != len(record["turns"]):
                raise ApplicationError("INTERVIEW_STATE_CHANGED")
            turns = [
                {**turn, "answer": answer}
                for turn, answer in zip(record["turns"], answers, strict=True)
            ]
            if turns == record["turns"]:
                return record
            # Old feedback describes different words, so it is no longer shown.
            saved = await self.repository.replace_if(
                record, {"turns": turns, "feedback": None, **self._remember_scores(record)}
            )
            if saved is not None:
                return saved
        raise ApplicationError("INTERVIEW_STATE_CHANGED")

    async def request_feedback(self, student_id: str, session_id: str, regenerate: bool) -> Record:
        for _ in range(CONFLICT_RETRIES):
            record = await self.get(student_id, session_id)
            if not record["turns"]:
                raise ApplicationError("INTERVIEW_NO_ANSWERS")
            existing = record.get("feedback")
            if existing and existing["status"] == "ready" and not regenerate:
                return record
            if not existing or existing["status"] != "queued":
                saved = await self.repository.replace_if(
                    record,
                    {
                        "feedback": {"status": "queued", "request_id": uuid4().hex},
                        **self._remember_scores(record),
                    },
                )
                if saved is None:
                    continue
                record = saved
            # Enqueueing is idempotent, so asking again repairs a crash between these writes.
            request_id = record["feedback"]["request_id"]
            await self.queue.enqueue(
                FEEDBACK_JOB,
                request_id,
                {"student_id": student_id, "session_id": session_id, "request_id": request_id},
            )
            return record
        raise ApplicationError("INTERVIEW_STATE_CHANGED")

    async def run_feedback(self, payload: dict[str, Any]) -> None:
        record = await self.repository.get(payload["student_id"], payload["session_id"])
        request = (record or {}).get("feedback") or {}
        if record is None or request.get("request_id") != payload["request_id"]:
            return  # Deleted, corrected or requested again since this job was queued.
        if request["status"] != "queued":
            return
        result = await self.pool.run(
            feedback.evaluate,
            record["role_name"],
            record["turns"],
            self.model,
            record.get("scored_rounds", []),
            record.get("rounds", feedback.FULL_INTERVIEW),
        )
        await self._store(payload, {"status": "ready", "result": result})

    async def feedback_failed(self, payload: dict[str, Any], error: str) -> None:
        await self._store(payload, {"status": "failed", "error": error})

    async def _store(self, payload: dict[str, Any], value: dict[str, Any]) -> None:
        request_id = payload["request_id"]
        await self.repository.save_feedback(
            payload["student_id"],
            payload["session_id"],
            request_id,
            {**value, "request_id": request_id},
        )

    async def _prepare_question(self, record: Record) -> Record:
        if record["status"] != "in_progress" or record.get("current"):
            return record
        context = record.get("context")
        if not context:
            raise ApplicationError("INTERVIEW_CONTEXT_CHANGED")
        question = await self.pool.run(
            structured.next_question, context, record["turns"], record["final_round"], self.model
        )
        changes: dict[str, Any] = (
            {"status": "completed", "context": None} if question["done"] else {"current": question}
        )
        saved = await self.repository.replace_if(record, changes)
        # If another request got there first, its question is the one that counts.
        return saved or await self.get(record["student_id"], record["session_id"])

    @staticmethod
    def _remember_scores(record: Record) -> dict[str, Any]:
        """Keep the last scores aside, so rounds that were not corrected can reuse them."""
        result = (record.get("feedback") or {}).get("result")
        return {"scored_rounds": result.get("categories", [])} if result else {}

    @staticmethod
    def _turn(current: dict[str, Any], answer: str) -> dict[str, str]:
        kept = ("stage", "question", "skill_id", "skill_name")
        return {**{key: current[key] for key in kept if current.get(key)}, "answer": answer}
