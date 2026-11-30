"""Exploratory content-word and NLI baselines on the fixed Mohler split."""
import argparse
import hashlib
import importlib.metadata
import json
import math
import statistics
from collections import Counter
from pathlib import Path

from baseline import linear_fit, tokens
from minilm_baseline import MODEL_ID, MODEL_REVISION
from mohler_benchmark import prepare

NLI_ID = "cross-encoder/nli-deberta-v3-small"
NLI_REVISION = "fa2804872c3b4bd748f38c0185cc85775361e735"


def content_coverage(answer, reference):
    """Proxy concepts: exact non-stopword reference tokens, not expert concepts."""
    from sklearn.feature_extraction.text import ENGLISH_STOP_WORDS
    ref = {t for t in tokens(reference) if t not in ENGLISH_STOP_WORDS}
    return len(ref & set(tokens(answer))) / len(ref) if ref else 0.0


def evaluate(rows, embedder, nli):
    import numpy as np
    from sklearn.linear_model import Ridge

    train = [r for r in rows if r["split"] == "train"]
    test = [r for r in rows if r["split"] == "test"]
    if not train or not test:
        raise ValueError("Both training and test answers are required")
    selected = train + test
    texts = list(dict.fromkeys([r["answer"] for r in selected] + [r["reference"] for r in selected]))
    embeddings = embedder.encode(texts, normalize_embeddings=True, show_progress_bar=False, batch_size=32)
    vectors = dict(zip(texts, embeddings, strict=True))
    similarity = [max(-1.0, min(1.0, sum(float(a)*float(b) for a, b in zip(vectors[r["answer"]], vectors[r["reference"]], strict=True)))) for r in selected]
    # Student answer is premise and the reference is hypothesis: does the answer support it?
    pairs = [(r["answer"], r["reference"]) for r in selected]
    logits = np.asarray(nli.predict(pairs, batch_size=16, show_progress_bar=True, convert_to_numpy=True))
    if logits.shape != (len(selected), 3) or not np.isfinite(logits).all():
        raise ValueError("NLI model must return three finite logits per example")
    probabilities = np.exp(logits - logits.max(axis=1, keepdims=True))
    probabilities /= probabilities.sum(axis=1, keepdims=True)
    # Pinned model card order: contradiction, entailment, neutral.
    features = [[content_coverage(r["answer"], r["reference"]), float(probabilities[i, 0]), float(probabilities[i, 1]), similarity[i]] for i, r in enumerate(selected)]
    n = len(train)
    train_x, test_x = features[:n], features[n:]
    y = [r["score_correctness_0_5"] for r in train]
    fits = {}
    for label, column in (("content_word_coverage", 0), ("nli_contradiction", 1), ("nli_entailment", 2), ("minilm", 3)):
        fits[label] = linear_fit([(x[column], value) for x, value in zip(train_x, y, strict=True)])
    # Predetermined fixed alpha. Content/NLI model excludes MiniLM; combined includes it.
    content_nli = Ridge(alpha=1.0).fit([x[:3] for x in train_x], y)
    combined = Ridge(alpha=1.0).fit(train_x, y)
    content_predictions = content_nli.predict([x[:3] for x in test_x])
    combined_predictions = combined.predict(test_x)
    median = statistics.median(y)
    names = ["median", *fits, "content_nli", "content_nli_minilm"]
    comparisons = {name: [] for name in names}
    details = []
    for i, (r, x) in enumerate(zip(test, test_x, strict=True)):
        predictions = {"median": median, "content_nli": float(content_predictions[i]), "content_nli_minilm": float(combined_predictions[i])}
        for name, column in (("content_word_coverage", 0), ("nli_contradiction", 1), ("nli_entailment", 2), ("minilm", 3)):
            intercept, slope = fits[name]
            predictions[name] = intercept + slope*x[column]
        predictions = {k: max(0.0, min(5.0, v)) for k, v in predictions.items()}
        for name, prediction in predictions.items():
            comparisons[name].append((r["question_id"], r["score_correctness_0_5"], prediction))
        details.append({"answer_id": r["answer_id"], "question_id": r["question_id"], "label": r["score_correctness_0_5"], "signals": {"content_word_coverage": x[0], "nli_contradiction": x[1], "nli_entailment": x[2], "minilm": x[3]}, "predictions": predictions})
    metrics = {}
    for name, values in comparisons.items():
        groups = {}
        for qid, y_true, y_pred in values:
            groups.setdefault(qid, []).append(abs(y_true-y_pred))
        metrics[name] = {"n": len(values), "mae": statistics.mean(abs(y_true-y_pred) for _, y_true, y_pred in values), "rmse": math.sqrt(statistics.mean((y_true-y_pred)**2 for _, y_true, y_pred in values)), "question_macro_mae": statistics.mean(statistics.mean(group) for group in groups.values())}
    return {"split_counts": dict(Counter(r["split"] for r in rows)), "test_metrics": metrics, "test_predictions": details, "calibration": {name: {"intercept": value[0], "slope": value[1]} for name, value in fits.items()}, "ridge_alpha": 1.0, "warning": "Exploratory comparison on previously inspected test set; NLI probabilities are not validated contradiction labels. No student IDs, expert concepts, or completeness labels. Validation unused."}


def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("--archive", default="data/mohler/original.zip")
    p.add_argument("--output", required=True)
    p.add_argument("--local-files-only", action="store_true")
    a = p.parse_args()
    try:
        target = Path(a.output)
        if target.exists():
            raise ValueError("Output exists; choose a new file")
        from sentence_transformers import CrossEncoder, SentenceTransformer
        rows = prepare(a.archive)
        embedder = SentenceTransformer(MODEL_ID, revision=MODEL_REVISION, device="cpu", local_files_only=a.local_files_only, trust_remote_code=False)
        nli = CrossEncoder(NLI_ID, revision=NLI_REVISION, device="cpu", local_files_only=a.local_files_only, trust_remote_code=False)
        labels = {int(k): v.lower() for k, v in nli.model.config.id2label.items()}
        if labels != {0: "contradiction", 1: "entailment", 2: "neutral"}:
            raise ValueError(f"Unexpected NLI label order: {labels}")
        result = evaluate(rows, embedder, nli)
        result["provenance"] = {"archive_sha256": hashlib.sha256(Path(a.archive).read_bytes()).hexdigest(), "embedder_id": MODEL_ID, "embedder_revision": MODEL_REVISION, "nli_id": NLI_ID, "nli_revision": NLI_REVISION, "nli_label_order": labels, "sentence_transformers_version": importlib.metadata.version("sentence-transformers"), "scikit_learn_version": importlib.metadata.version("scikit-learn"), "nli_max_length": nli.max_length, "device": "cpu"}
        target.parent.mkdir(parents=True, exist_ok=True)
        target.write_text(json.dumps(result, indent=2)+"\n", encoding="utf-8")
        print(json.dumps({"test_metrics": result["test_metrics"], "warning": result["warning"], "output": str(target)}, indent=2))
    except (OSError, ValueError, KeyError, RuntimeError) as exc:
        p.exit(2, f"Error: {exc}\n")


if __name__ == "__main__":
    main()
