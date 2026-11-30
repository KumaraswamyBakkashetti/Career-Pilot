"""Export explicitly synthetic workbook examples to the IAEM JSONL contract."""

import argparse
import json
from pathlib import Path

from openpyxl import load_workbook

from baseline import load_data


def records(ws):
    rows = ws.iter_rows(values_only=True)
    headers = next(rows)
    if len(set(headers)) != len(headers):
        raise ValueError("Duplicate workbook headers")
    for values in rows:
        if any(value is not None for value in values):
            yield dict(zip(headers, values, strict=True))


def score(value):
    if value in (None, "", "NA"):
        return None
    if isinstance(value, bool) or str(value) not in {"1", "2", "3", "4", "5"}:
        raise ValueError("Scores must be integers 1–5 or NA")
    return int(value)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--workbook", required=True)
    parser.add_argument("--questions", required=True)
    parser.add_argument("--output", required=True)
    args = parser.parse_args()
    try:
        book = load_workbook(args.workbook, data_only=True, read_only=True)
        labels = {}
        for row in records(book["Adjudication"]):
            aid = row.get("answer_id")
            if not aid or aid in labels or row.get("label_source") != "synthetic_illustrative":
                raise ValueError("Each adjudication must have a unique ID and synthetic_illustrative label")
            labels[aid] = row
        exported = []
        seen = set()
        for row in records(book["Answers"]):
            aid = row.get("answer_id")
            if not aid or aid in seen or row.get("origin") != "synthetic" or aid not in labels:
                raise ValueError("Each answer must have a unique ID, synthetic origin and matching label")
            seen.add(aid)
            label = labels[aid]
            exported.append({
                "answer_id": aid, "student_id": row.get("student_id"),
                "question_id": row.get("question_id"), "answer": row.get("answer"),
                "origin": "synthetic", "label_source": "illustrative", "split": row.get("split"),
                "correctness": score(label.get("correctness")),
                "completeness": score(label.get("completeness")),
            })
        if seen != set(labels):
            raise ValueError("Adjudication contains IDs without matching answers")
        target = Path(args.output)
        if target.exists():
            raise ValueError("Output already exists; choose a new file name")
        # Validate through the same loader before writing the requested final file.
        from tempfile import NamedTemporaryFile
        with NamedTemporaryFile(mode="w", encoding="utf-8", suffix=".jsonl", dir=target.parent, delete=False) as tmp:
            temp_path = Path(tmp.name)
            for row in exported:
                tmp.write(json.dumps(row, ensure_ascii=False) + "\n")
        try:
            load_data(args.questions, temp_path, allow_synthetic=True)
            temp_path.replace(target)
        finally:
            temp_path.unlink(missing_ok=True)
        print(f"Exported {len(exported)} synthetic records to {target}")
    except (ValueError, KeyError, OSError) as exc:
        parser.exit(2, f"Error: {exc}\n")


if __name__ == "__main__":
    main()
