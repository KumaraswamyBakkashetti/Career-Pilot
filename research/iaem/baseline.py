"""Offline IAEM baseline signals; no network access or pretrained weights."""

import argparse
import json
import math
import re
import statistics
from collections import Counter
from pathlib import Path


def tokens(value):
    return re.findall(r"[a-z0-9]+", value.casefold())


def phrase_present(phrase, answer):
    needle = tokens(phrase)
    return bool(needle) and any(answer[i : i + len(needle)] == needle for i in range(len(answer)))


def coverage(answer, concepts):
    words = tokens(answer)
    return sum(any(phrase_present(alias, words) for alias in group) for group in concepts) / len(
        concepts
    )


def tfidf_similarity(answer, reference, training_texts):
    """Fit IDF on train texts only, then compare two documents using cosine."""
    docs = [set(tokens(text)) for text in training_texts]
    frequency = Counter(word for doc in docs for word in doc)
    n = len(docs)

    def vector(text):
        counts = Counter(tokens(text))
        return {word: count * (math.log((n + 1) / (frequency[word] + 1)) + 1) for word, count in counts.items()}

    a, b = vector(answer), vector(reference)
    denom = math.sqrt(sum(v * v for v in a.values()) * sum(v * v for v in b.values()))
    return sum(value * b.get(word, 0) for word, value in a.items()) / denom if denom else 0.0


def load_data(question_path, answer_path, allow_synthetic=False):
    bank = json.loads(Path(question_path).read_text(encoding="utf-8"))
    questions = {}
    for item in bank["questions"]:
        if not isinstance(item.get("id"), str) or not item["id"] or item["id"] in questions:
            raise ValueError("Question IDs must be nonempty and unique")
        if not item.get("reference") or not item.get("concepts") or any(not group or any(not isinstance(alias, str) or not tokens(alias) for alias in group) for group in item["concepts"]):
            raise ValueError(f"Invalid reference or concepts: {item['id']}")
        questions[item["id"]] = item
    records = []
    ids = set()
    question_splits, student_splits = {}, {}
    for line_number, line in enumerate(Path(answer_path).read_text(encoding="utf-8").splitlines(), 1):
        if not line.strip():
            continue
        row = json.loads(line)
        for key in ("answer_id", "student_id", "question_id", "answer"):
            if not isinstance(row.get(key), str) or not row[key].strip():
                raise ValueError(f"Line {line_number}: invalid {key}")
        if row["answer_id"] in ids or row["question_id"] not in questions:
            raise ValueError(f"Line {line_number}: duplicate answer or unknown question")
        ids.add(row["answer_id"])
        split = row.get("split")
        if split not in {"train", "validation", "test"}:
            raise ValueError(f"Line {line_number}: invalid split")
        if row.get("origin") not in {"human", "synthetic"}:
            raise ValueError(f"Line {line_number}: invalid origin")
        synthetic = row["origin"] == "synthetic"
        if synthetic and (not allow_synthetic or row.get("label_source") != "illustrative"):
            raise ValueError("Synthetic examples require --allow-synthetic and illustrative labels")
        if not synthetic and row.get("label_source") != "human_adjudicated":
            raise ValueError("Human answers require human_adjudicated labels")
        for dimension in ("correctness", "completeness"):
            score = row.get(dimension)
            if score is not None and (type(score) is not int or not 1 <= score <= 5):
                raise ValueError(f"Line {line_number}: invalid {dimension}")
        for key, seen in (("question_id", question_splits), ("student_id", student_splits)):
            if row[key] in seen and seen[row[key]] != split:
                raise ValueError(f"Split leakage for {key}: {row[key]}")
            seen[row[key]] = split
        records.append(row)
    if not records:
        raise ValueError("No answers found")
    return bank, questions, records


def linear_fit(pairs):
    if not pairs:
        return None
    mean_x = statistics.mean(x for x, _ in pairs)
    mean_y = statistics.mean(y for _, y in pairs)
    denominator = sum((x - mean_x) ** 2 for x, _ in pairs)
    slope = sum((x - mean_x) * (y - mean_y) for x, y in pairs) / denominator if denominator else 0.0
    return mean_y - slope * mean_x, slope


def evaluate(bank, questions, rows):
    train = [row for row in rows if row["split"] == "train"]
    test = [row for row in rows if row["split"] == "test"]
    if not train or not test:
        raise ValueError("At least one training and one test answer are required")
    train_texts = [row["answer"] for row in train] + [questions[row["question_id"]]["reference"] for row in train]
    median = {dim: statistics.median(values) if (values := [row[dim] for row in train if row[dim] is not None]) else None for dim in ("correctness", "completeness")}
    calibrators = {}
    for name in ("concept_coverage", "tfidf_similarity"):
        pairs = []
        for row in train:
            question = questions[row["question_id"]]
            signal = coverage(row["answer"], question["concepts"]) if name == "concept_coverage" else tfidf_similarity(row["answer"], question["reference"], train_texts)
            if row["completeness"] is not None:
                pairs.append((signal, row["completeness"]))
        calibrators[name] = linear_fit(pairs)
    output = []
    for row in test:
        question = questions[row["question_id"]]
        signals = {"concept_coverage": coverage(row["answer"], question["concepts"]), "tfidf_similarity": tfidf_similarity(row["answer"], question["reference"], train_texts)}
        predicted = {name: max(1.0, min(5.0, coefficients[0] + coefficients[1] * signals[name])) if coefficients else None for name, coefficients in calibrators.items()}
        output.append({"answer_id": row["answer_id"], "question_id": row["question_id"], "signals": signals, "completeness_predictions": predicted, "labels": {dim: row[dim] for dim in median}})
    metrics = {}
    for dim in median:
        pairs = [(row["labels"][dim], median[dim]) for row in output if row["labels"][dim] is not None and median[dim] is not None]
        metrics[f"median_{dim}"] = {"n": len(pairs), "mae": sum(abs(a-b) for a,b in pairs)/len(pairs) if pairs else None}
    for name in calibrators:
        pairs = [(row["labels"]["completeness"], row["completeness_predictions"][name]) for row in output if row["labels"]["completeness"] is not None and row["completeness_predictions"][name] is not None]
        metrics[f"{name}_completeness"] = {"n": len(pairs), "mae": sum(abs(a-b) for a,b in pairs)/len(pairs) if pairs else None}
    return {"question_bank_version": bank["version"], "warning": "Research prototype; synthetic results are not research evidence" if any(row["origin"] == "synthetic" for row in rows) else "Research prototype; do not use for automated decisions", "train_count": len(train), "test_count": len(test), "metrics": metrics, "test_predictions": output}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("command", choices=("validate", "evaluate"))
    parser.add_argument("--questions", required=True)
    parser.add_argument("--answers", required=True)
    parser.add_argument("--allow-synthetic", action="store_true")
    args = parser.parse_args()
    try:
        bank, questions, rows = load_data(args.questions, args.answers, args.allow_synthetic or args.command == "validate")
        result = evaluate(bank, questions, rows) if args.command == "evaluate" else {"question_bank_version": bank["version"], "questions": len(questions), "answers": len(rows), "status": "valid", "synthetic_count": sum(row["origin"] == "synthetic" for row in rows)}
        print(json.dumps(result, indent=2))
    except (ValueError, KeyError, OSError, json.JSONDecodeError) as exc:
        parser.exit(2, f"Error: {exc}\n")


if __name__ == "__main__":
    main()
