"""Hints and answers for reported questions, written by a hosted model and saved for everyone.

Only the text of a question from a public page is sent. A question about the student's own life
gets coaching and no answer, because the model would invent a story that is not theirs.
"""

import asyncio
import hashlib
import json
import re
import urllib.error
import urllib.request
from dataclasses import dataclass
from datetime import UTC, datetime
from typing import Any, Protocol

from pydantic import BaseModel, ValidationError

from app.core.errors import ApplicationError
from app.core.metrics import metrics
from app.modules.company.extract import Kind
from app.modules.company.service import CompanyService
from app.modules.student.security import AttemptLimiter

NEW_ANSWERS_PER_DAY = 40  # For one student; the free plan has 100 a day for everyone.
# Increase it when the instructions below change, so that questions are answered again.
ANSWER_VERSION = 1
TIMEOUT_SECONDS = 40
MAX_RESPONSE_BYTES = 1_000_000
SHORT_WAIT_SECONDS = 60  # A longer wait means that the daily limit is reached.
PERSONAL = re.compile(
    r"\b(?:about (?:yourself|a time)|why do you want|why should we|what did you|have you ever"
    r"|your (?:[\w-]+ ){0,3}(?:projects?|experiences?|strengths?|weakness(?:es)?|careers?|team"
    r"|role|background|goals?|achievements?|motivation)"
    r"|you(?:'ve|’ve| have)? (?:handled|built|worked|led|faced|solved|made|learned|designed"
    r"|implemented|disagreed|failed))\b",
    re.I,
)
INVENTED = re.compile(
    r"\b(?:(?:in|at|from) my (?:previous|last|current|final|first|own)\b"
    r"|my (?:team|manager|project|company|colleagues?)\b"
    r"|I (?:handled|built|worked|led|faced|solved|made|learned|designed|implemented|used|was"
    r"|had|missed|chose|created|developed)\b)",
    re.I,
)
ANSWER = """You help a student prepare for a job interview. \
Answer the interview question correctly and in simple English.
hint: one sentence that points in the right direction without giving the answer away.
answer: the direct answer in 2 to 4 sentences. Never write about experiences of your own.
points: 3 to 6 short points a good answer covers, in order. For a coding problem, the steps of \
the best solution.
code: for a coding or SQL problem, complete correct code (Python unless the question names \
another language). Otherwise an empty string.
complexity: time and space complexity of that code, otherwise an empty string.
follow_up: one question the interviewer may ask next.
If the question is unclear or information is missing, say what you assume in the answer."""
COACHING = """You coach a student for a job interview. The question asks about the student's own \
life, work or opinions, and you know nothing about them.
Write to the student as "you", in simple English. Never write a sample answer, and never state \
anything as if it happened to them.
hint: one or two sentences on what the interviewer wants to find out.
points: 3 to 5 short instructions, in order, for building the answer from the student's own example.
avoid: one common mistake.
follow_up: one question the interviewer may ask next."""
TEXT = {"type": "string"}
LIST = {"type": "array", "items": TEXT}
ANSWER_FIELDS = {
    "hint": TEXT,
    "answer": TEXT,
    "points": LIST,
    "code": TEXT,
    "complexity": TEXT,
    "follow_up": TEXT,
}
COACHING_FIELDS = {"hint": TEXT, "points": LIST, "avoid": TEXT, "follow_up": TEXT}


class Answer(BaseModel):
    personal: bool  # The student has to answer from their own life, so `answer` is empty.
    hint: str
    answer: str = ""
    points: list[str]
    code: str = ""
    complexity: str = ""
    avoid: str = ""
    follow_up: str
    model: str


@dataclass(frozen=True)
class AnswerWriter:
    base_url: str
    api_key: str
    model: str

    def _ask(self, question: str, personal: bool) -> Answer:
        fields = COACHING_FIELDS if personal else ANSWER_FIELDS
        schema = {
            "type": "object",
            "additionalProperties": False,
            "required": list(fields),
            "properties": fields,
        }
        request = urllib.request.Request(
            f"{self.base_url}/v1/chat/completions",
            data=json.dumps(
                {
                    "model": self.model,
                    "temperature": 0.2,
                    "reasoning_effort": "low" if personal else "medium",
                    "max_completion_tokens": 4000,
                    "messages": [
                        {"role": "system", "content": COACHING if personal else ANSWER},
                        {"role": "user", "content": question},
                    ],
                    "response_format": {
                        "type": "json_schema",
                        "json_schema": {"name": "answer", "strict": True, "schema": schema},
                    },
                }
            ).encode(),
            headers={
                "Content-Type": "application/json",
                "Authorization": f"Bearer {self.api_key}",
                "User-Agent": "CareerPilot",
            },
            method="POST",
        )
        metrics.count("careerpilot_answers_requested_total")
        try:
            with urllib.request.urlopen(request, timeout=TIMEOUT_SECONDS) as response:
                reply = json.loads(response.read(MAX_RESPONSE_BYTES))
            written = json.loads(reply["choices"][0]["message"]["content"])
            return Answer(**written, personal=personal, model=self.model)
        except urllib.error.HTTPError as exc:
            wait = exc.headers.get("retry-after") or "0"
            exc.close()
            if exc.code in (401, 403):
                raise ApplicationError("ANSWERS_NOT_CONFIGURED") from exc
            if exc.code == 429 and wait.isdigit() and int(wait) > SHORT_WAIT_SECONDS:
                raise ApplicationError("ANSWERS_LIMIT") from exc
            raise ApplicationError("ANSWERS_FAILED") from exc
        except (OSError, ValueError, KeyError, IndexError, TypeError, ValidationError) as exc:
            raise ApplicationError("ANSWERS_FAILED") from exc

    def write(self, question: str, kind: Kind) -> Answer:
        if kind != "behavioral" and not PERSONAL.search(question):
            answer = self._ask(question, personal=False)
            if not INVENTED.search(answer.answer):
                return answer
        return self._ask(question, personal=True)


class AnswerRepository(Protocol):
    async def get(self, answer_id: str) -> dict[str, Any] | None: ...

    async def save(self, record: dict[str, Any]) -> None: ...


class AnswerService:
    def __init__(
        self, companies: CompanyService, repository: AnswerRepository, writer: AnswerWriter | None
    ) -> None:
        self.companies = companies
        self.repository = repository
        self.writer = writer
        self.limiter = AttemptLimiter(companies.student.auth.store, window_minutes=24 * 60)

    async def get(self, student_id: str, guide_id: str, text: str) -> Answer:
        # Only questions from a guide, so nothing a student types can be sent.
        question = await self.companies.question(guide_id, text)
        words = re.sub(r"\W+", " ", (question.full_text or question.text).casefold()).strip()
        answer_id = hashlib.sha256(f"{ANSWER_VERSION}:{words}".encode()).hexdigest()
        saved = await self.repository.get(answer_id)
        if saved:
            return Answer(**saved)
        if self.writer is None:
            raise ApplicationError("ANSWERS_NOT_CONFIGURED")
        await self.limiter.check("answers", student_id, NEW_ANSWERS_PER_DAY)
        answer = await asyncio.to_thread(
            self.writer.write, question.full_text or question.text, question.kind
        )
        await self.repository.save(
            {
                "_id": answer_id,
                "question": question.text,
                "written_at": datetime.now(UTC),
                **answer.model_dump(),
            }
        )
        return answer
