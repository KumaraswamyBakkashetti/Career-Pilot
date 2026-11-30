"""Local, research-only speech-to-text prototype; no backend integration."""

import argparse
import hashlib
import importlib.metadata
import json
import time
import wave
from pathlib import Path

MAX_BYTES = 20 * 1024 * 1024
MAX_SECONDS = 120


def inspect_audio(path):
    path = Path(path)
    if path.suffix.lower() != ".wav" or not path.is_file():
        raise ValueError("Provide an existing PCM WAV file")
    if path.stat().st_size == 0 or path.stat().st_size > MAX_BYTES:
        raise ValueError("WAV must be nonempty and no larger than 20 MiB")
    with wave.open(str(path), "rb") as audio:
        channels, rate, frames, width = audio.getnchannels(), audio.getframerate(), audio.getnframes(), audio.getsampwidth()
        if audio.getcomptype() != "NONE" or channels not in (1, 2) or width not in (1, 2, 3, 4) or rate < 8000 or rate > 48000:
            raise ValueError("Use uncompressed mono/stereo PCM WAV at 8–48 kHz")
        duration = frames / rate
        if not 0 < duration <= MAX_SECONDS:
            raise ValueError("Audio must be longer than zero and at most 120 seconds")
        if len(audio.readframes(frames)) != frames * channels * width:
            raise ValueError("WAV data is truncated")
    return duration


def transcribe(model, audio_path, language=None, beam_size=5):
    duration = inspect_audio(audio_path)
    start = time.perf_counter()
    segments, info = model.transcribe(str(audio_path), language=language, beam_size=beam_size, vad_filter=False)
    items = [{"start": segment.start, "end": segment.end, "text": segment.text.strip()} for segment in segments]
    elapsed = time.perf_counter() - start
    return {"transcript": " ".join(item["text"] for item in items).strip(), "segments": items, "language": info.language, "language_probability": info.language_probability, "audio_duration_seconds": duration, "transcription_seconds": elapsed, "real_time_factor": elapsed / duration}


def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("--audio", required=True, help="Local uncompressed PCM WAV (max 120 seconds)")
    p.add_argument("--output", required=True, help="New private JSON file; existing files are never overwritten")
    p.add_argument("--model", default="base", help="Whisper model size or local model directory")
    p.add_argument("--language", default=None, help="Optional language code, e.g. en")
    p.add_argument("--local-files-only", action="store_true")
    args = p.parse_args()
    try:
        inspect_audio(args.audio)
        target = Path(args.output)
        if target.exists():
            raise ValueError("Output already exists; choose another path")
        from faster_whisper import WhisperModel
        start = time.perf_counter()
        model = WhisperModel(args.model, device="cpu", compute_type="int8", local_files_only=args.local_files_only)
        load_time = time.perf_counter() - start
        result = transcribe(model, args.audio, args.language)
        result["metadata"] = {"model": args.model, "model_revision": "not pinned; record local snapshot or hash for research", "faster_whisper_version": importlib.metadata.version("faster-whisper"), "device": "cpu", "compute_type": "int8", "beam_size": 5, "vad_filter": False, "model_load_seconds": load_time, "audio_sha256": hashlib.sha256(Path(args.audio).read_bytes()).hexdigest()}
        # Mode x prevents accidental overwrite; transcripts may contain sensitive speech.
        with target.open("x", encoding="utf-8") as output:
            json.dump(result, output, indent=2, ensure_ascii=False)
            output.write("\n")
        print(f"Transcript saved to {target}; review it before use.")
    except (ValueError, OSError, EOFError, wave.Error, RuntimeError, ImportError) as exc:
        p.exit(2, f"Error: {exc}\n")


if __name__ == "__main__":
    main()
