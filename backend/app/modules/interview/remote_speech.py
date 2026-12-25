"""Client for a speech service with the OpenAI-compatible transcription endpoint."""

import json
import urllib.error
import urllib.request
from dataclasses import dataclass
from uuid import uuid4

from app.core.errors import ApplicationError
from app.modules.interview.service import validate_audio

MAX_RESPONSE_BYTES = 262_144


@dataclass(frozen=True)
class RemoteSpeech:
    base_url: str
    model: str
    api_key: str = ""

    def transcribe(self, content: bytes, hints: str = "") -> dict[str, str]:
        validate_audio(content)
        boundary = uuid4().hex
        fields = {"model": self.model, "response_format": "json"}
        if prompt := " ".join(hints[:500].split()):
            fields["prompt"] = prompt
        body = b"".join(
            (
                f'--{boundary}\r\nContent-Disposition: form-data; name="{name}"\r\n\r\n{value}\r\n'
            ).encode()
            for name, value in fields.items()
        )
        body += (
            f'--{boundary}\r\nContent-Disposition: form-data; name="file"; filename="audio.wav"\r\n'
            "Content-Type: audio/wav\r\n\r\n"
        ).encode()
        body += content + f"\r\n--{boundary}--\r\n".encode()
        headers = {"Content-Type": f"multipart/form-data; boundary={boundary}"}
        if self.api_key:
            headers["Authorization"] = f"Bearer {self.api_key}"
        request = urllib.request.Request(
            self.base_url.rstrip("/") + "/v1/audio/transcriptions",
            data=body,
            headers=headers,
            method="POST",
        )
        opener = urllib.request.build_opener(urllib.request.ProxyHandler({}))
        try:
            with opener.open(request, timeout=120) as response:
                text = json.loads(response.read(MAX_RESPONSE_BYTES))["text"]
            if not isinstance(text, str):
                raise ValueError("Transcript is not text")
            return {"transcript": text.strip()}
        except (urllib.error.URLError, OSError, ValueError, KeyError, TypeError) as exc:
            raise ApplicationError("INTERVIEW_UNAVAILABLE") from exc
