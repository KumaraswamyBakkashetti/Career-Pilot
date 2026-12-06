"""Keep the local Whisper model warm for interview transcript previews."""

import json
import sys

from faster_whisper import WhisperModel
from transcribe import inspect_audio

model = WhisperModel(
    "small.en", device="cpu", compute_type="int8", local_files_only=True
)
for line in sys.stdin:
    try:
        request = json.loads(line)
        audio = request["audio"]
        hints = request.get("hints", "")
        if not isinstance(hints, str) or len(hints) > 500:
            raise ValueError("Invalid speech hints")
        inspect_audio(audio)
        segments, _ = model.transcribe(
            audio, language="en", beam_size=5, hotwords=hints or None
        )
        transcript = " ".join(segment.text.strip() for segment in segments).strip()
        print(
            json.dumps({"transcript": transcript}, ensure_ascii=False),
            flush=True,
        )
    except Exception:
        print(json.dumps({"error": "transcription failed"}), flush=True)
