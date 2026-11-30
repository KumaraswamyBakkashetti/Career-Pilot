"""Validate blinded expert annotations, report agreement, and evaluate NLI."""

import argparse
import csv
import hashlib
import importlib.metadata
import json
from collections import Counter
from pathlib import Path

from create_expert_pilot import safe, select_cases
from mohler_benchmark import prepare
from mohler_concept_nli import NLI_ID, NLI_REVISION

RELATIONS = ("ENTAILMENT", "CONTRADICTION", "INSUFFICIENT")
TECHNICAL = ("YES", "NO")
NA = "NOT_ASSESSABLE"
RUBRIC = "concept-nli-v0.1-draft"
CONCEPT_FIELDS = ("concepts_supported", "concepts_missing", "concepts_contradicted")


def read_csv(path, required):
    with Path(path).open(encoding="utf-8-sig", newline="") as stream:
        reader = csv.DictReader(stream)
        if not reader.fieldnames or len(reader.fieldnames) != len(set(reader.fieldnames)):
            raise ValueError(f"{path}: missing or duplicate headers")
        missing = set(required) - set(reader.fieldnames)
        if missing:
            raise ValueError(f"{path}: missing columns {sorted(missing)}")
        rows = []
        for row in reader:
            if None in row or any(value is None for value in row.values()):
                raise ValueError(f"{path}: malformed CSV row")
            rows.append({key: value.strip() for key, value in row.items()})
        return rows


def index_answers(rows, cases, label):
    indexed = {}
    for row in rows:
        aid = row["answer_id"]
        if aid not in cases or aid in indexed:
            raise ValueError(f"{label}: unknown or duplicate answer ID {aid!r}")
        case = cases[aid]
        if row["question_id"] != case["question_id"]:
            raise ValueError(f"{label}: wrong question for {aid}")
        for field, source in (("question", "question"), ("source_reference", "reference"), ("student_answer", "answer")):
            if field in row and row[field] != safe(case[source]).strip():
                raise ValueError(f"{label}: source text changed for {aid} ({field})")
        indexed[aid] = row
    if set(indexed) != set(cases):
        raise ValueError(f"{label}: missing {len(set(cases) - set(indexed))} pilot answer IDs")
    return indexed


def read_consensus(path, question_ids):
    required = ("question_id", "adjudicator_id", "reference_suitability", "concept_id", "concept_definition", "rubric_version", "review_status")
    rows = read_csv(path, required)
    concepts = {qid: set() for qid in question_ids}
    unsuitable = set()
    for row in rows:
        qid = row["question_id"]
        if qid not in concepts:
            raise ValueError(f"Consensus: unknown question {qid!r}")
        status = row["review_status"]
        if status in ("", "UNREVIEWED"):
            continue
        if status != "ADJUDICATED" or not row["adjudicator_id"] or row["rubric_version"] != RUBRIC:
            raise ValueError(f"Consensus: invalid completion fields for {qid}")
        if row["reference_suitability"] == "NOT_ASSESSABLE":
            unsuitable.add(qid)
            continue
        if row["reference_suitability"] != "SUITABLE" or not row["concept_id"] or not row["concept_definition"]:
            raise ValueError(f"Consensus: approved concept ID and definition required for {qid}")
        if row["concept_id"] in concepts[qid]:
            raise ValueError(f"Consensus: duplicate concept ID for {qid}")
        concepts[qid].add(row["concept_id"])
    if any(concepts[q] for q in unsuitable):
        raise ValueError("Consensus: question cannot be both suitable and not assessable")
    return concepts, unsuitable


def validate_annotation(row, case, concepts, unsuitable, role):
    relation = row["reference_relation"]
    technical = row["technical_contradiction"]
    if role == "adjudication":
        status = row["review_status"]
        if status in ("", "UNREVIEWED"):
            if relation or technical:
                raise ValueError(f"{role}: set review_status ADJUDICATED for completed labels")
            return False
        if status != "ADJUDICATED":
            raise ValueError(f"{role}: status must be ADJUDICATED or UNREVIEWED")
    elif not relation and not technical and not row["rater_id"]:
        return False
    aid, qid = case["answer_id"], case["question_id"]
    if relation not in (*RELATIONS, NA) or technical not in (*TECHNICAL, NA):
        raise ValueError(f"{role} {aid}: invalid or incomplete labels")
    person = row["adjudicator_id"] if role == "adjudication" else row["rater_id"]
    if not person or row["rubric_version"] != RUBRIC or not row["rationale"]:
        raise ValueError(f"{role} {aid}: reviewer ID, rubric version and rationale are required")
    if (relation == NA or technical == NA) and not row["not_assessable_reason"]:
        raise ValueError(f"{role} {aid}: not assessable reason required")
    if qid in unsuitable and (relation != NA or technical != NA):
        raise ValueError(f"{role} {aid}: unsuitable question requires NOT_ASSESSABLE")
    if qid not in unsuitable and not concepts[qid]:
        raise ValueError(f"{role} {aid}: adjudicated concept definitions required")
    span = row["contradiction_span"]
    if relation == "CONTRADICTION" or technical == "YES":
        if not span or span.casefold() not in case["answer"].casefold():
            raise ValueError(f"{role} {aid}: contradiction span must occur in the original answer")
    selected = []
    for field in CONCEPT_FIELDS:
        selected.extend(item.strip() for item in row[field].split(";") if item.strip())
    if len(selected) != len(set(selected)) or not set(selected).issubset(concepts[qid]):
        raise ValueError(f"{role} {aid}: duplicate or unknown concept IDs")
    if relation != NA and technical != NA and set(selected) != concepts[qid]:
        raise ValueError(f"{role} {aid}: every agreed concept must be classified")
    return True


def agreement(first, second, field, labels):
    pairs = [(first[k][field], second[k][field]) for k in sorted(first.keys() & second.keys()) if first[k][field] in labels and second[k][field] in labels]
    matrix = {a: {b: 0 for b in labels} for a in labels}
    for a, b in pairs:
        matrix[a][b] += 1
    n = len(pairs)
    observed = sum(a == b for a, b in pairs) / n if n else None
    expected = sum(sum(a == label for a, _ in pairs) * sum(b == label for _, b in pairs) for label in labels) / n**2 if n else None
    kappa = (observed - expected) / (1 - expected) if n and expected < 1 else None
    return {"assessable_pairs": n, "excluded_not_assessable": len(first.keys() & second.keys()) - n, "agreement": observed, "cohen_kappa": kappa, "matrix_reviewer1_by_reviewer2": matrix}


def evaluate_predictions(actual, predicted):
    matrix = {a: {b: 0 for b in RELATIONS} for a in RELATIONS}
    for a, b in zip(actual, predicted, strict=True):
        matrix[a][b] += 1
    metrics = {}
    for label in RELATIONS:
        tp = matrix[label][label]
        support = sum(matrix[label].values())
        predicted_count = sum(matrix[x][label] for x in RELATIONS)
        precision = tp / predicted_count if predicted_count else None
        recall = tp / support if support else None
        f1 = 2 * precision * recall / (precision + recall) if precision is not None and recall is not None and precision + recall else (0.0 if support and predicted_count else None)
        metrics[label] = {"support": support, "predicted": predicted_count, "precision": precision, "recall": recall, "f1": f1}
    return {"n": len(actual), "confusion_matrix_expert_by_model": matrix, "per_class": metrics}


def concept_agreement(first, second, cases, concepts):
    pairs = []
    for aid in sorted(first.keys() & second.keys()):
        a, b = first[aid], second[aid]
        if NA in (a["reference_relation"], a["technical_contradiction"], b["reference_relation"], b["technical_contradiction"]):
            continue
        def statuses(row):
            return {concept.strip(): field.removeprefix("concepts_") for field in CONCEPT_FIELDS for concept in row[field].split(";") if concept.strip()}
        sa, sb = statuses(a), statuses(b)
        for cid in sorted(concepts[cases[aid]["question_id"]]):
            pairs.append((sa[cid], sb[cid]))
    return {"assessable_concept_pairs": len(pairs), "agreement": sum(a == b for a, b in pairs) / len(pairs) if pairs else None, "note": "Concept observations are clustered within answers; this descriptive agreement is not a confidence interval."}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("command", choices=("validate", "evaluate"))
    parser.add_argument("--pilot", default="data/mohler/expert_pilot_v1")
    parser.add_argument("--archive", default="data/mohler/original.zip")
    parser.add_argument("--output", help="Optional new JSON report; will not overwrite")
    parser.add_argument("--local-files-only", action="store_true")
    args = parser.parse_args()
    try:
        root = Path(args.pilot)
        paths = [root / "reviewer_1/answer_annotations.csv", root / "reviewer_2/answer_annotations.csv", root / "coordinator_private/adjudication_template.csv", root / "coordinator_private/concept_consensus_template.csv", root / "coordinator_private/manifest.json"]
        manifest = json.loads(paths[4].read_text(encoding="utf-8"))
        archive_hash = hashlib.sha256(Path(args.archive).read_bytes()).hexdigest()
        if archive_hash != manifest["archive_sha256"]:
            raise ValueError("Archive checksum does not match pilot manifest")
        cases = {row["answer_id"]: row for row in select_cases(prepare(args.archive))}
        if len(cases) != manifest["sample_count"] or {r["question_id"] for r in cases.values()} != set(manifest["question_ids"]):
            raise ValueError("Pilot manifest does not match source selection")
        base = ("answer_id", "question_id", "reference_relation", "technical_contradiction", "contradiction_span", *CONCEPT_FIELDS, "not_assessable_reason", "rationale", "rubric_version")
        r1 = index_answers(read_csv(paths[0], (*base, "rater_id", "question", "source_reference", "student_answer")), cases, "reviewer 1")
        r2 = index_answers(read_csv(paths[1], (*base, "rater_id", "question", "source_reference", "student_answer")), cases, "reviewer 2")
        adj = index_answers(read_csv(paths[2], (*base, "adjudicator_id", "review_status")), cases, "adjudication")
        concepts, unsuitable = read_consensus(paths[3], set(manifest["question_ids"]))
        completed = []
        for role, data in (("reviewer 1", r1), ("reviewer 2", r2), ("adjudication", adj)):
            valid = {aid: row for aid, row in data.items() if validate_annotation(row, cases[aid], concepts, unsuitable, role)}
            completed.append(valid)
        first, second, adjudicated = completed
        for aid in first.keys() & second.keys():
            if first[aid]["rater_id"] == second[aid]["rater_id"]:
                raise ValueError(f"{aid}: independent reviewer IDs must differ")
        for aid in adjudicated:
            if aid not in first or aid not in second:
                raise ValueError(f"{aid}: two independent completed reviews required before adjudication")
        report = {"pilot_records": len(cases), "completed": {"reviewer_1": len(first), "reviewer_2": len(second), "adjudicated": len(adjudicated)}, "agreement": {"reference_relation": agreement(first, second, "reference_relation", RELATIONS), "technical_contradiction": agreement(first, second, "technical_contradiction", TECHNICAL), "concept_status": concept_agreement(first, second, cases, concepts)}, "checksums_sha256": {str(path): hashlib.sha256(path.read_bytes()).hexdigest() for path in paths}, "warning": "Validation pilot, not an independent final test; source student IDs unavailable. Technical contradictions and concept labels are not evaluated by this NLI model."}
        report["annotation_status"] = manifest.get("status", "UNKNOWN")
        if str(manifest.get("status", "")).startswith("DEMO_"):
            report["warning"] = "DEMO ONLY: illustrative simulated labels, not expert review or research ground truth. " + report["warning"]
        if args.command == "evaluate":
            selected = [(aid, row) for aid, row in adjudicated.items() if row["reference_relation"] in RELATIONS]
            if not selected:
                raise ValueError("No completed, assessable adjudicated labels; complete expert review first")
            from sentence_transformers import CrossEncoder
            model = CrossEncoder(NLI_ID, revision=NLI_REVISION, device="cpu", local_files_only=args.local_files_only, trust_remote_code=False)
            labels = {int(k): v.lower() for k, v in model.model.config.id2label.items()}
            if labels != {0: "contradiction", 1: "entailment", 2: "neutral"}:
                raise ValueError(f"Unexpected NLI label order: {labels}")
            logits = model.predict([(cases[aid]["answer"], cases[aid]["reference"]) for aid, _ in selected], show_progress_bar=False, convert_to_numpy=True)
            import numpy as np
            if logits.shape != (len(selected), 3) or not np.isfinite(logits).all():
                raise ValueError("NLI returned invalid logits")
            mapping = ("CONTRADICTION", "ENTAILMENT", "INSUFFICIENT")
            predictions = [mapping[int(index)] for index in logits.argmax(axis=1)]
            report["nli_evaluation"] = evaluate_predictions([row["reference_relation"] for _, row in selected], predictions)
            report["nli_evaluation"]["excluded_adjudicated_not_assessable"] = len(adjudicated) - len(selected)
            report["nli_evaluation"]["predictions"] = [{"answer_id": aid, "expert": row["reference_relation"], "model": prediction} for (aid, row), prediction in zip(selected, predictions, strict=True)]
            report["nli_evaluation"]["model"] = {"id": NLI_ID, "revision": NLI_REVISION, "sentence_transformers_version": importlib.metadata.version("sentence-transformers"), "method": "argmax; answer premise, source reference hypothesis", "device": "cpu"}
        encoded = json.dumps(report, indent=2) + "\n"
        if args.output:
            with Path(args.output).open("x", encoding="utf-8") as stream:
                stream.write(encoded)
        print(encoded)
    except (ValueError, OSError, KeyError, json.JSONDecodeError, RuntimeError) as exc:
        parser.exit(2, f"Error: {exc}\n")


if __name__ == "__main__":
    main()
