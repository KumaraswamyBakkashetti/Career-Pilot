"""Hints and answers: saved once, never personal, and never sent anything a student typed."""

import json
from collections.abc import Iterator
from copy import deepcopy
from http.server import BaseHTTPRequestHandler, HTTPServer
from threading import Thread
from typing import Any

import pytest

from app.core.errors import ApplicationError
from app.modules.company.answers import PERSONAL, AnswerWriter
from app.modules.student.security import AttemptLimiter, MemorySecurityStore
from tests.test_company import PATH, ask, searching, work  # noqa: F401
from tests.test_interview_history import OTHER, Harness, api  # noqa: F401

ANSWER = {
    "hint": "Think of waiting.",
    "answer": "Two threads wait for each other forever.",
    "points": ["Four conditions", "Lock order"],
    "code": "",
    "complexity": "",
    "follow_up": "How do you prevent it?",
}
COACHING = {"hint": "h", "points": ["Pick one"], "avoid": "a", "follow_up": "f"}


class Model(BaseHTTPRequestHandler):
    status = 200
    wait = ""
    answer: dict[str, Any] = ANSWER
    seen: list[dict[str, Any]] = []

    def do_POST(self) -> None:
        body = json.loads(self.rfile.read(int(self.headers["Content-Length"])))
        Model.seen.append(body)
        fields = body["response_format"]["json_schema"]["schema"]["properties"]
        written = Model.answer if "answer" in fields else COACHING
        self.send_response(Model.status)
        if Model.wait:
            self.send_header("retry-after", Model.wait)
        self.end_headers()
        reply = {"choices": [{"message": {"content": json.dumps(written)}}]}
        self.wfile.write(json.dumps(reply).encode())

    def log_message(self, *_args: Any) -> None:
        pass


@pytest.fixture
def writer() -> Iterator[AnswerWriter]:
    server = HTTPServer(("127.0.0.1", 0), Model)
    Model.status, Model.wait, Model.answer, Model.seen = 200, "", ANSWER, []
    Thread(target=server.serve_forever, daemon=True).start()
    yield AnswerWriter(f"http://127.0.0.1:{server.server_port}", "secret", "a-model")
    server.shutdown()
    server.server_close()


class MemoryAnswers:
    def __init__(self) -> None:
        self.records: dict[str, dict[str, Any]] = {}

    async def get(self, answer_id: str) -> dict[str, Any] | None:
        return deepcopy(self.records.get(answer_id))

    async def save(self, record: dict[str, Any]) -> None:
        self.records[record["_id"]] = record


@pytest.fixture
def answering(searching: Harness, writer: AnswerWriter) -> Harness:  # noqa: F811
    service = searching.app.state.answers
    service.repository, service.writer = MemoryAnswers(), writer
    service.limiter = AttemptLimiter(MemorySecurityStore(), 24 * 60)
    return searching


@pytest.mark.parametrize(
    ("question", "personal"),
    [
        ("Explain CAP theorem with a real outage you handled", True),
        ("What did you learn from this experience?", True),
        ("Explain your final-year project.", True),
        ("Walk me through a challenging technical problem you've solved.", True),
        ("How would you design a cache?", False),
        ("Why is quicksort fast?", False),
        ("How do you detect a cycle in a linked list?", False),
    ],
)
def test_questions_about_the_student_are_recognised(question: str, personal: bool) -> None:
    assert bool(PERSONAL.search(question)) is personal


def test_no_story_is_ever_written_for_a_student(writer: AnswerWriter) -> None:
    told = writer.write("Tell me about a time you failed.", "behavioral")
    assert told.personal and told.answer == "" and len(Model.seen) == 1
    # An answer that turns out to be a story is thrown away.
    Model.answer = {**ANSWER, "answer": "In my previous role, I missed a deadline."}
    told = writer.write("Explain deadlines.", "technical")
    assert told.personal and told.answer == "" and len(Model.seen) == 3


@pytest.mark.parametrize(
    ("status", "wait", "code"),
    [
        (401, "", "ANSWERS_NOT_CONFIGURED"),
        (429, "3000", "ANSWERS_LIMIT"),
        (429, "5", "ANSWERS_FAILED"),
        (500, "", "ANSWERS_FAILED"),
    ],
)
def test_problems_have_a_clear_code(
    writer: AnswerWriter, status: int, wait: str, code: str
) -> None:
    Model.status, Model.wait = status, wait
    with pytest.raises(ApplicationError) as caught:
        writer.write("What is a deadlock?", "technical")
    assert caught.value.code == code


def test_an_answer_is_written_once_and_shared(answering: Harness) -> None:
    guide = ask(answering)
    work(answering)
    path = f"{PATH}/{guide['guide_id']}"
    assert guide["answers"] and answering.client.get(path).json()["answers"]
    body = {"question": "What is a deadlock?"}
    first = answering.client.post(f"{path}/answers", json=body)
    assert first.status_code == 200, first.text
    assert first.json() == {**ANSWER, "avoid": "", "personal": False, "model": "a-model"}
    # The question is all that is sent.
    assert Model.seen[0]["messages"][1]["content"] == body["question"]
    answering.act_as(OTHER)
    assert answering.client.post(f"{path}/answers", json=body).json() == first.json()
    assert len(Model.seen) == 1

    unknown = answering.client.post(f"{path}/answers", json={"question": "My phone is 123?"})
    assert unknown.status_code == 404 and len(Model.seen) == 1

    # Saved answers still open without a key; new ones say what is missing.
    answering.app.state.answers.writer = None
    assert answering.client.get(path).json()["answers"] is False
    assert answering.client.post(f"{path}/answers", json=body).json() == first.json()
    other = {"question": "How would you deal with overfitting?"}
    missing = answering.client.post(f"{path}/answers", json=other)
    assert missing.json()["error"]["code"] == "ANSWERS_NOT_CONFIGURED"
