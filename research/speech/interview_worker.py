"""Keep local Whisper models warm for interview transcripts and live previews."""

import json
import os
import sys

from faster_whisper import BatchedInferencePipeline, WhisperModel
from transcribe import inspect_audio

# The most accurate installed model writes the saved answer; a lighter one drives live text.
FINAL_MODELS = ("small.en", "small", "base.en", "base", "tiny.en", "tiny")
PREVIEW_MODELS = ("base.en", "base", "tiny.en", "tiny")
SMALLEST_MODELS = ("base", "tiny")
THREADS = min(8, max(4, (os.cpu_count() or 4) // 2))


def load_first(names, loaded):
    """Return the first installed model. Weights are never downloaded here."""
    failure = None
    for name in names:
        if name in loaded:
            return name
        try:
            loaded[name] = WhisperModel(
                name,
                device="cpu",
                compute_type="int8",
                local_files_only=True,
                cpu_threads=THREADS,
            )
            return name
        except Exception as exc:  # Missing and damaged snapshots raise different types.
            failure = exc
    raise RuntimeError("No Whisper model is installed") from failure


def load_models():
    loaded = {}
    chosen = os.environ.get("CP_LOCAL_SPEECH_MODEL", "").strip()
    final = load_first((chosen, *FINAL_MODELS) if chosen else FINAL_MODELS, loaded)
    try:
        preview = load_first(PREVIEW_MODELS, loaded)
    except RuntimeError:
        preview = final
    return {"final": (final, loaded[final]), "preview": (preview, loaded[preview])}


def handle(request, models):
    if request.get("warm"):
        return {"ready": True, "model": models["final"][0]}
    hints = request.get("hints", "")
    mode = request.get("mode", "final")
    if not isinstance(hints, str) or len(hints) > 500:
        raise ValueError("Invalid speech hints")
    if mode not in models:
        raise ValueError("Invalid transcription mode")
    inspect_audio(request["audio"])
    name, model = models[mode]
    options = {
        "language": "en",
        "vad_filter": True,
        # Carrying text forward can make Whisper repeat one phrase for a whole answer.
        "condition_on_previous_text": False,
    }
    if mode == "final" and not name.startswith(SMALLEST_MODELS):
        # A bare word list makes larger models drop full stops; a sentence does not.
        # Batching long answers is faster and was as accurate as a wider search.
        segments, _ = BatchedInferencePipeline(model=model).transcribe(
            request["audio"],
            beam_size=1,
            batch_size=8,
            hotwords=f"Hello, this is a job interview. We will talk about {hints}."
            if hints
            else None,
            **options,
        )
    else:
        segments, _ = model.transcribe(
            request["audio"],
            beam_size=1 if mode == "preview" else 5,
            hotwords=hints or None,
            **options,
        )
    text = " ".join(segment.text.strip() for segment in segments).strip()
    # Hints can make Whisper start a sentence in lower case.
    return {"transcript": text[:1].upper() + text[1:]}


def main():
    models = load_models()
    for line in sys.stdin:
        try:
            response = handle(json.loads(line), models)
        except Exception:
            response = {"error": "transcription failed"}
        print(json.dumps(response, ensure_ascii=False), flush=True)


if __name__ == "__main__":
    # Windows pipes default to a legacy code page, which cannot carry every transcript.
    sys.stdin.reconfigure(encoding="utf-8")
    sys.stdout.reconfigure(encoding="utf-8")
    main()
