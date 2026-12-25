import json
import urllib.error
from typing import Any

import pytest

from app.core.errors import ApplicationError
from app.modules.interview import llm, llm_followups


def test_generation_sends_reviewed_context_to_local_model(monkeypatch: Any) -> None:
    captured: dict[str, Any] = {}

    class Response:
        def __enter__(self) -> "Response":
            return self

        def __exit__(self, *args: Any) -> None:
            pass

        def read(self, size: int) -> bytes:
            return json.dumps(
                {"message": {"content": json.dumps({"question": "Why do writes slow down?"})}}
            ).encode()

    class Opener:
        def open(self, request: Any, timeout: int) -> Response:
            captured["url"] = request.full_url
            captured["body"] = json.loads(request.data)
            return Response()

    monkeypatch.setattr(llm.urllib.request, "build_opener", lambda *args: Opener())
    monkeypatch.setattr(
        llm_followups.service,
        "questions",
        lambda: [{"id": "sql_index", "question": "What is an index?"}],
    )
    result = llm_followups.generate(
        "sql_index", "It slows writes", "What is an index?", [], llm.LanguageModel("qwen2.5:1.5b")
    )
    assert result["question"] == "Why do writes slow down?"
    assert captured["url"] == "http://127.0.0.1:11434/api/chat"
    assert (
        json.loads(captured["body"]["messages"][1]["content"])["answer_transcript"]
        == "It slows writes"
    )
    assert captured["body"]["stream"] is False


def test_missing_server_has_explicit_error(monkeypatch: Any) -> None:
    class Opener:
        def open(self, *args: Any, **kwargs: Any) -> None:
            raise urllib.error.URLError("unavailable")

    monkeypatch.setattr(llm.urllib.request, "build_opener", lambda *args: Opener())
    monkeypatch.setattr(
        llm_followups.service,
        "questions",
        lambda: [{"id": "sql_index", "question": "Index?"}],
    )
    with pytest.raises(ApplicationError) as exc:
        llm_followups.generate(
            "sql_index", "Answer", "Index?", [], llm.LanguageModel("qwen2.5:1.5b")
        )
    assert exc.value.code == "INTERVIEW_LLM_UNAVAILABLE"


def test_invalid_output_is_retried_with_schema(monkeypatch: Any) -> None:
    outputs = iter(
        [
            "not json",
            json.dumps({"question": "What? Why?"}),
            json.dumps({"question": "What did you learn from that project?"}),
        ]
    )
    requests: list[dict[str, Any]] = []

    class Response:
        def __enter__(self) -> "Response":
            return self

        def __exit__(self, *args: Any) -> None:
            pass

        def read(self, size: int) -> bytes:
            return json.dumps({"message": {"content": next(outputs)}}).encode()

    class Opener:
        def open(self, request: Any, timeout: int) -> Response:
            requests.append(json.loads(request.data))
            return Response()

    monkeypatch.setattr(llm.urllib.request, "build_opener", lambda *args: Opener())
    assert llm_followups.ask_model(
        "system", {"answer": "I built a project"}, llm.LanguageModel("model")
    ) == ("What did you learn from that project?")
    assert len(requests) == 3
    assert requests[0]["format"]["required"] == ["question"]


def test_generic_followup_is_retried(monkeypatch: Any) -> None:
    outputs = iter(
        [
            json.dumps({"question": "Can you elaborate?"}),
            json.dumps({"question": "How did you optimize the PostgreSQL query?"}),
        ]
    )

    class Response:
        def __enter__(self) -> "Response":
            return self

        def __exit__(self, *args: Any) -> None:
            pass

        def read(self, size: int) -> bytes:
            return json.dumps({"message": {"content": next(outputs)}}).encode()

    class Opener:
        def open(self, request: Any, timeout: int) -> Response:
            return Response()

    monkeypatch.setattr(llm.urllib.request, "build_opener", lambda *args: Opener())
    assert llm_followups.ask_model(
        "system", {"latest_answer": "I optimized a PostgreSQL query"}, llm.LanguageModel("model")
    ) == ("How did you optimize the PostgreSQL query?")


def test_repeated_invalid_output_fails_after_bounded_retries(monkeypatch: Any) -> None:
    calls = 0

    class Response:
        def __enter__(self) -> "Response":
            return self

        def __exit__(self, *args: Any) -> None:
            pass

        def read(self, size: int) -> bytes:
            return b'{"message":{"content":"{}"}}'

    class Opener:
        def open(self, request: Any, timeout: int) -> Response:
            nonlocal calls
            calls += 1
            return Response()

    monkeypatch.setattr(llm.urllib.request, "build_opener", lambda *args: Opener())
    with pytest.raises(ApplicationError) as exc:
        llm_followups.ask_model("system", {}, llm.LanguageModel("model"))
    assert exc.value.code == "INTERVIEW_LLM_INVALID_OUTPUT"
    assert calls == llm_followups.MAX_GENERATION_ATTEMPTS
