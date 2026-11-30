"""Create a blinded, unannotated Mohler validation-split expert pilot."""
import argparse
import csv
import hashlib
import json
import random
from collections import Counter, defaultdict
from pathlib import Path

from mohler_benchmark import prepare

SEED = 20261130


def safe(value):
    """Prevent spreadsheet execution of source text; disclose prefix in protocol."""
    s = str(value or "")
    return "'" + s if s.lstrip().startswith(("=", "+", "-", "@")) else s


def write_csv(path, headers, rows):
    with path.open("x", newline="", encoding="utf-8-sig") as stream:
        writer = csv.DictWriter(stream, fieldnames=headers, extrasaction="raise")
        writer.writeheader()
        writer.writerows(rows)


def select_cases(rows, per_question=6):
    rng = random.Random(SEED)
    groups = defaultdict(list)
    for row in rows:
        if row["split"] == "validation" and row["answer"]:
            groups[row["question_id"]].append(row)
    selected = []
    for question_id in sorted(groups):
        candidates = sorted(groups[question_id], key=lambda r: (r["score_correctness_0_5"], r["answer_id"]))
        if len(candidates) < per_question:
            raise ValueError(f"Not enough answers for {question_id}")
        # Evenly spaced grade quantiles provide diversity, not a representative sample.
        positions = [round(i * (len(candidates) - 1) / (per_question - 1)) for i in range(per_question)]
        selected.extend(candidates[position] for position in positions)
    rng.shuffle(selected)
    return selected


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--archive", default="data/mohler/original.zip")
    parser.add_argument("--output", default="data/mohler/expert_pilot_v1")
    args = parser.parse_args()
    target = Path(args.output)
    if target.exists():
        parser.error("Output already exists; select a new directory")
    rows = select_cases(prepare(args.archive))
    target.mkdir(parents=True)
    questions = {}
    for row in rows:
        questions[row["question_id"]] = row
    question_rows = [{"question_id": qid, "question": safe(row["question"]), "source_reference": safe(row["reference"]), "review_status": "UNREVIEWED", "reviewer_id": "", "reference_suitability": "", "proposed_concepts": "", "alternate_correct_answers": "", "ambiguities": "", "rationale_and_source": ""} for qid, row in sorted(questions.items())]
    annotation_rows = [{"answer_id": row["answer_id"], "question_id": row["question_id"], "question": safe(row["question"]), "source_reference": safe(row["reference"]), "student_answer": safe(row["answer"]), "rater_id": "", "reference_relation": "", "technical_contradiction": "", "contradiction_span": "", "concepts_supported": "", "concepts_missing": "", "concepts_contradicted": "", "not_assessable_reason": "", "rationale": "", "rubric_version": "concept-nli-v0.1-draft"} for row in rows]
    for name in ("reviewer_1", "reviewer_2"):
        directory = target / name
        directory.mkdir()
        write_csv(directory / "question_concepts.csv", list(question_rows[0]), question_rows)
        write_csv(directory / "answer_annotations.csv", list(annotation_rows[0]), annotation_rows)
    coordinator = target / "coordinator_private"
    coordinator.mkdir()
    write_csv(coordinator / "concept_consensus_template.csv", ["question_id", "adjudicator_id", "reference_suitability", "concept_id", "concept_definition", "accepted_alternatives", "ambiguities", "source", "rubric_version", "review_status"], [{"question_id": qid, "review_status": "UNREVIEWED"} for qid in sorted(questions)])
    write_csv(coordinator / "adjudication_template.csv", ["answer_id", "question_id", "adjudicator_id", "reference_relation", "technical_contradiction", "contradiction_span", "concepts_supported", "concepts_missing", "concepts_contradicted", "not_assessable_reason", "rationale", "rubric_version", "review_status"], [{"answer_id": r["answer_id"], "question_id": r["question_id"], "review_status": "UNREVIEWED"} for r in rows])
    manifest = {"status": "UNREVIEWED", "source": "Mohler original archive; validation assignment only", "archive_sha256": hashlib.sha256(Path(args.archive).read_bytes()).hexdigest(), "sample_seed": SEED, "sampling": "six grade-quantile answers per question; not representative", "question_ids": sorted(questions), "sample_count": len(rows), "by_question": dict(Counter(r["question_id"] for r in rows)), "student_identifiers": "not available", "reviewer_blinding": "No original grades, model predictions, or other reviewer labels in reviewer files", "warning": "Not expert-reviewed; obtain source reuse permission as needed; do not treat validation sample as a final held-out test."}
    (coordinator / "manifest.json").write_text(json.dumps(manifest, indent=2)+"\n", encoding="utf-8")
    print(json.dumps(manifest, indent=2))


if __name__ == "__main__":
    main()
