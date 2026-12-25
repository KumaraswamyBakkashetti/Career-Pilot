"""HTTP client for an Ollama-compatible chat server."""

import json
import urllib.error
import urllib.request
from dataclasses import dataclass
from time import perf_counter
from typing import Any

from app.core.errors import ApplicationError
from app.core.metrics import metrics

DEFAULT_LLM_URL = "http://127.0.0.1:11434"
MAX_RESPONSE_BYTES = 65536
# Ollama's default can be smaller than a full interview, and it drops the excess silently.
CONTEXT_TOKENS = 8192


@dataclass(frozen=True)
class LanguageModel:
    name: str
    base_url: str = DEFAULT_LLM_URL
    variation: float = 0.0  # Added to the temperature when an earlier attempt was unusable.

    def chat(
        self,
        system: str,
        data: dict[str, Any],
        schema: dict[str, Any],
        temperature: float,
        max_tokens: int,
        timeout: int = 120,
    ) -> str:
        """Return the raw message. Malformed envelopes raise ValueError so callers can retry."""
        payload = json.dumps(
            {
                "model": self.name,
                "stream": False,
                "keep_alive": "15m",
                "format": schema,
                "options": {
                    "temperature": temperature + self.variation,
                    "num_predict": max_tokens,
                    "num_ctx": CONTEXT_TOKENS,
                },
                "messages": [
                    {"role": "system", "content": system},
                    {"role": "user", "content": json.dumps(data, ensure_ascii=False)},
                ],
            }
        ).encode("utf-8")
        request = urllib.request.Request(
            self.base_url.rstrip("/") + "/api/chat",
            data=payload,
            headers={"Content-Type": "application/json"},
            method="POST",
        )
        # Interview text is private: never route it through an environment proxy.
        opener = urllib.request.build_opener(urllib.request.ProxyHandler({}))
        start = perf_counter()
        outcome = "ok"
        try:
            with opener.open(request, timeout=timeout) as response:
                raw = response.read(MAX_RESPONSE_BYTES + 1)
        except (urllib.error.URLError, TimeoutError, OSError) as exc:
            outcome = "unavailable"
            raise ApplicationError("INTERVIEW_LLM_UNAVAILABLE") from exc
        finally:
            metrics.observe("careerpilot_llm_seconds", perf_counter() - start, outcome=outcome)
        if len(raw) > MAX_RESPONSE_BYTES:
            raise ValueError("Response too large")
        try:
            content = json.loads(raw)["message"]["content"]
        except (KeyError, TypeError) as exc:
            raise ValueError("Unexpected response shape") from exc
        if not isinstance(content, str):
            raise ValueError("Response content is not text")
        return content
