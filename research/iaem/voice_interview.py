"""Review-first local speech-to-interview-baseline research workflow."""

import argparse
import hashlib
import json
import math
import subprocess
from pathlib import Path

from baseline import phrase_present, tokens
from minilm_baseline import MODEL_ID, MODEL_REVISION

HERE = Path(__file__).resolve().parent
SPEECH = HERE.parent / "speech"


def feedback(bank, question_id, answer, model):
    matches = [q for q in bank["questions"] if q["id"] == question_id]
    if len(matches) != 1:
        raise ValueError("Unknown or duplicate question ID; check questions.json")
    if not answer.strip():
        raise ValueError("Reviewed transcript is empty")
    q = matches[0]
    vectors = model.encode([answer, q["reference"]], normalize_embeddings=True, show_progress_bar=False)
    similarity = sum(float(a) * float(b) for a, b in zip(vectors[0], vectors[1], strict=True))
    if not math.isfinite(similarity):
        raise ValueError("Model returned a non-finite similarity")
    words = tokens(answer)
    groups = [{"aliases": group, "matched": any(phrase_present(alias, words) for alias in group)} for group in q["concepts"]]
    return {
        "question_bank_version": bank["version"], "question_id": question_id,
        "question": q["question"], "reference": q["reference"],
        "reviewed_transcript": answer.strip(),
        "reviewed_transcript_sha256": hashlib.sha256(answer.encode("utf-8")).hexdigest(),
        "semantic_similarity": max(-1.0, min(1.0, similarity)),
        "concept_keyword_groups": groups,
        "model": {"id": MODEL_ID, "revision": MODEL_REVISION, "device": "cpu", "max_sequence_length": model.max_seq_length},
        "warning": "Research signals only; not a validated correctness or interview score. Keyword matches can miss paraphrases and cannot detect contradictions. Long answers may be truncated by the model. Human review is required."
    }


def main():
    p = argparse.ArgumentParser(description=__doc__)
    sub = p.add_subparsers(dest="command", required=True)
    t = sub.add_parser("transcribe", help="Create a transcription and editable review file")
    t.add_argument("--audio", required=True)
    t.add_argument("--draft", required=True, help="New transcription JSON path")
    t.add_argument("--review-file", required=True, help="New text file to review and correct")
    t.add_argument("--language", default="en")
    t.add_argument("--local-files-only", action="store_true")
    e = sub.add_parser("evaluate", help="Evaluate a human-reviewed transcript")
    e.add_argument("--question-id", required=True)
    e.add_argument("--reviewed", required=True)
    e.add_argument("--confirm-reviewed", action="store_true", required=True, help="Confirm you reviewed and corrected the transcript")
    e.add_argument("--questions", default=str(HERE / "questions.json"))
    e.add_argument("--output", required=True)
    e.add_argument("--local-files-only", action="store_true")
    a = p.parse_args()
    try:
        if a.command == "transcribe":
            draft, review = Path(a.draft), Path(a.review_file)
            if draft.resolve() == review.resolve() or draft.exists() or review.exists():
                raise ValueError("Choose two different, new output files")
            python = SPEECH / ".venv" / ("Scripts/python.exe" if __import__("os").name == "nt" else "bin/python")
            if not python.is_file():
                raise ValueError(f"Speech environment not found: {python}")
            draft.parent.mkdir(parents=True, exist_ok=True)
            review.parent.mkdir(parents=True, exist_ok=True)
            command = [str(python), str(SPEECH / "transcribe.py"), "--audio", a.audio, "--output", str(draft), "--language", a.language]
            if a.local_files_only:
                command.append("--local-files-only")
            subprocess.run(command, check=True)
            transcript = json.loads(draft.read_text(encoding="utf-8"))["transcript"]
            with review.open("x", encoding="utf-8") as f:
                f.write(transcript + "\n")
            print(f"Review and correct this file before evaluation: {review}")
        else:
            target = Path(a.output)
            if target.exists():
                raise ValueError("Output already exists; choose another path")
            answer = Path(a.reviewed).read_text(encoding="utf-8-sig")
            bank = json.loads(Path(a.questions).read_text(encoding="utf-8"))
            if not answer.strip() or not any(q["id"] == a.question_id for q in bank["questions"]):
                raise ValueError("Reviewed transcript must be nonempty and question ID must exist")
            from sentence_transformers import SentenceTransformer
            model = SentenceTransformer(MODEL_ID, revision=MODEL_REVISION, device="cpu", local_files_only=a.local_files_only, trust_remote_code=False)
            result = feedback(bank, a.question_id, answer, model)
            target.parent.mkdir(parents=True, exist_ok=True)
            with target.open("x", encoding="utf-8") as f:
                json.dump(result, f, indent=2, ensure_ascii=False)
                f.write("\n")
            print(f"Research feedback saved to {target}. Review its limitations before use.")
    except (ValueError, OSError, KeyError, RuntimeError, ImportError, subprocess.CalledProcessError) as exc:
        p.exit(2, f"Error: {exc}\n")


if __name__ == "__main__":
    main()
