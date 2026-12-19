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
        mode = request.get("mode", "final")
        if not isinstance(hints, str) or len(hints) > 500:
            raise ValueError("Invalid speech hints")
        if mode not in ("final", "preview"):
            raise ValueError("Invalid transcription mode")
        inspect_audio(audio)
        is_preview = mode == "preview"
        segments, _ = model.transcribe(
            audio,
            language="en",
            beam_size=1 if is_preview else 5,
            vad_filter=True,
            condition_on_previous_text=not is_preview,
            hotwords=hints or None,
        )
        transcript = " ".join(segment.text.strip() for segment in segments).strip()
        print(
            json.dumps({"transcript": transcript}, ensure_ascii=False),
            flush=True,
        )
    except Exception:
        print(json.dumps({"error": "transcription failed"}), flush=True)
