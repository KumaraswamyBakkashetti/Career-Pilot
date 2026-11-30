"""MiniLM answer/reference similarity baseline for offline research evaluation."""

import argparse
import importlib.metadata
import json
import math

from baseline import linear_fit, load_data

MODEL_ID = "sentence-transformers/all-MiniLM-L6-v2"
MODEL_REVISION = "c9745ed1d9f207416be6d2e6f8de32d1f16199bf"


def evaluate_semantic(bank, questions, rows, model):
    train = [row for row in rows if row["split"] == "train"]
    test = [row for row in rows if row["split"] == "test"]
    if not train or not test:
        raise ValueError("At least one training and one test answer are required")
    texts = list(dict.fromkeys(
        [row["answer"] for row in train + test]
        + [questions[row["question_id"]]["reference"] for row in train + test]
    ))
    embeddings = model.encode(texts, normalize_embeddings=True, show_progress_bar=False)
    vectors = dict(zip(texts, embeddings, strict=True))

    def similarity(row):
        answer = vectors[row["answer"]]
        reference = vectors[questions[row["question_id"]]["reference"]]
        result = sum(float(a) * float(b) for a, b in zip(answer, reference, strict=True))
        if not math.isfinite(result):
            raise ValueError("Model returned a non-finite similarity")
        return max(-1.0, min(1.0, result))

    pairs = [(similarity(row), row["completeness"]) for row in train if row["completeness"] is not None]
    calibration = linear_fit(pairs)
    predictions = []
    for row in test:
        signal = similarity(row)
        prediction = max(1.0, min(5.0, calibration[0] + calibration[1] * signal)) if calibration else None
        predictions.append({"answer_id": row["answer_id"], "question_id": row["question_id"], "similarity": signal, "completeness_prediction": prediction, "completeness_label": row["completeness"]})
    errors = [abs(row["completeness_label"] - row["completeness_prediction"]) for row in predictions if row["completeness_label"] is not None and row["completeness_prediction"] is not None]
    return {
        "question_bank_version": bank["version"],
        "warning": "Synthetic examples are not research evidence" if any(row["origin"] == "synthetic" for row in rows) else "Similarity is not a correctness or proficiency score",
        "train_count": len(train), "test_count": len(test),
        "calibration": {"training_labeled_count": len(pairs), "intercept": calibration[0] if calibration else None, "slope": calibration[1] if calibration else None},
        "metrics": {"completeness_mae": sum(errors) / len(errors) if errors else None, "labeled_test_count": len(errors)},
        "test_predictions": predictions,
    }


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--questions", required=True)
    parser.add_argument("--answers", required=True)
    parser.add_argument("--allow-synthetic", action="store_true")
    parser.add_argument("--local-files-only", action="store_true", help="Use cached weights without network access")
    args = parser.parse_args()
    try:
        bank, questions, rows = load_data(args.questions, args.answers, args.allow_synthetic)
        if not any(row["split"] == "train" for row in rows) or not any(row["split"] == "test" for row in rows):
            raise ValueError("At least one training and one test answer are required")
        try:
            from sentence_transformers import SentenceTransformer
        except ImportError as exc:
            raise ValueError("Install optional dependencies: python -m pip install -r requirements-minilm.txt") from exc
        model = SentenceTransformer(MODEL_ID, revision=MODEL_REVISION, device="cpu", local_files_only=args.local_files_only, trust_remote_code=False)
        result = evaluate_semantic(bank, questions, rows, model)
        result["model"] = {"id": MODEL_ID, "revision": MODEL_REVISION, "sentence_transformers_version": importlib.metadata.version("sentence-transformers"), "device": "cpu", "max_sequence_length": model.max_seq_length}
        print(json.dumps(result, indent=2))
    except (ValueError, KeyError, OSError, RuntimeError) as exc:
        parser.exit(2, f"Error: {exc}\n")


if __name__ == "__main__":
    main()
