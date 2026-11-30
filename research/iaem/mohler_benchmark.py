"""Prepare and benchmark Mohler's original 0–5 correctness grades."""
import argparse
import hashlib
import html
import importlib.metadata
import json
import math
import re
import statistics
import zipfile
from collections import Counter
from pathlib import Path

from baseline import linear_fit, tokens
from minilm_baseline import MODEL_ID, MODEL_REVISION


def clean(text):
    return re.sub(r"\s+", " ", html.unescape(re.sub(r"<br\s*/?>", " ", text, flags=re.I))).strip()


def prepare(archive):
    with zipfile.ZipFile(archive) as z:
        def read(name):
            data = z.read(name)
            try:
                return data.decode("utf-8")
            except UnicodeDecodeError:
                return data.decode("cp1252")
        ids = [s.strip() for s in read("data/docs/files").splitlines() if s.strip() and not s.strip().startswith("#")]
        def indexed(name):
            result = {}
            for line in read(name).splitlines():
                key, value = line.split(maxsplit=1)
                if key in result:
                    raise ValueError(f"Duplicate question: {key}")
                result[key] = clean(value)
            return result
        questions, references = indexed("data/raw/questions"), indexed("data/raw/answers")
        rows = []
        for qid in ids:
            assignment = int(qid.split(".")[0])
            split = "train" if assignment <= 7 else "validation" if assignment <= 8 else "test"
            answer_lines = read(f"data/raw/{qid}").splitlines()
            grades = read(f"data/scores/{qid}/ave").splitlines()
            if len(answer_lines) != len(grades):
                raise ValueError(f"Answer/grade count mismatch for {qid}")
            for index, (line, grade) in enumerate(zip(answer_lines, grades, strict=True)):
                prefix, _, answer = line.partition(" ")
                if prefix != qid:
                    raise ValueError(f"Unexpected question prefix: {qid}")
                grade = float(grade)
                if not math.isfinite(grade) or not 0 <= grade <= 5:
                    raise ValueError(f"Invalid 0–5 grade for {qid}")
                rows.append({"answer_id": f"{qid}.{index}", "question_id": qid, "assignment": assignment, "question": questions[qid], "reference": references[qid], "answer": clean(answer), "score_correctness_0_5": grade, "split": split, "student_id": None})
    # Keep earlier splits authoritative: discard exact question and answer text
    # appearing in a later split. This cannot detect paraphrases or student overlap.
    kept = []
    prior_questions, prior_answers = set(), set()
    for split in ("train", "validation", "test"):
        current = [r for r in rows if r["split"] == split]
        valid = [r for r in current if r["question"].casefold() not in prior_questions and r["answer"].casefold() not in prior_answers]
        kept.extend(valid)
        prior_questions.update(r["question"].casefold() for r in valid)
        prior_answers.update(r["answer"].casefold() for r in valid if r["answer"])
    return kept


def lexical_signals(answer, reference):
    a, b = set(tokens(answer)), set(tokens(reference))
    return len(a & b) / len(b) if b else 0.0


def run(rows, model):
    from sklearn.feature_extraction.text import TfidfVectorizer
    from sklearn.linear_model import Ridge

    train = [r for r in rows if r["split"] == "train"]
    test = [r for r in rows if r["split"] == "test"]
    if not train or not test:
        raise ValueError("Missing train or test records")
    texts = list(dict.fromkeys([r["answer"] for r in rows] + [r["reference"] for r in rows]))
    embeddings = model.encode(texts, normalize_embeddings=True, show_progress_bar=False, batch_size=32)
    vectors = dict(zip(texts, embeddings, strict=True))
    def similarity(r):
        return max(-1.0, min(1.0, sum(float(a)*float(b) for a,b in zip(vectors[r["answer"]], vectors[r["reference"]], strict=True))))
    # Vocabulary and IDF are learned strictly from training answers/references.
    tfidf = TfidfVectorizer(lowercase=True, token_pattern=r"(?u)\b\w+\b")
    tfidf.fit([r["answer"] for r in train] + [r["reference"] for r in train])
    def features(batch):
        answers = tfidf.transform([r["answer"] for r in batch])
        refs = tfidf.transform([r["reference"] for r in batch])
        cosine = answers.multiply(refs).sum(axis=1).A1
        return [[similarity(r), float(cos), lexical_signals(r["answer"], r["reference"]), math.log1p(len(tokens(r["answer"]))) ] for r, cos in zip(batch, cosine, strict=True)]
    train_x, test_x = features(train), features(test)
    train_y = [r["score_correctness_0_5"] for r in train]
    names = ("minilm", "tfidf", "reference_term_overlap", "answer_length")
    calibrations = {name: linear_fit([(x[i], y) for x, y in zip(train_x, train_y, strict=True)]) for i, name in enumerate(names)}
    median = statistics.median(r["score_correctness_0_5"] for r in train)
    # Fixed regularization, no hyperparameter selection on validation or test.
    ridge = Ridge(alpha=1.0).fit(train_x, train_y)
    ridge_predictions = ridge.predict(test_x)
    comparisons = {name: [] for name in ("median", *names, "ridge_combined")}
    detail = []
    for row, x, ridge_value in zip(test, test_x, ridge_predictions, strict=True):
        predictions = {"median": median, "ridge_combined": float(ridge_value)}
        for i, name in enumerate(names):
            coeff = calibrations[name]
            assert coeff is not None
            predictions[name] = coeff[0] + coeff[1] * x[i]
        predictions = {name: max(0.0, min(5.0, value)) for name, value in predictions.items()}
        for name, value in predictions.items():
            comparisons[name].append((row["question_id"], row["score_correctness_0_5"], value))
        detail.append({"answer_id": row["answer_id"], "question_id": row["question_id"], "correctness_label": row["score_correctness_0_5"], "predictions": predictions})
    metrics = {}
    for name, predictions in comparisons.items():
        by_question = {}
        for qid, actual, predicted in predictions:
            by_question.setdefault(qid, []).append(abs(actual - predicted))
        metrics[name] = {"n": len(predictions), "mae": statistics.mean(abs(a-p) for _, a, p in predictions), "rmse": math.sqrt(statistics.mean((a-p)**2 for _, a, p in predictions)), "question_macro_mae": statistics.mean(statistics.mean(v) for v in by_question.values())}
    return {"split_record_counts": dict(Counter(r["split"] for r in rows)), "split_question_counts": {s: len({r["question_id"] for r in rows if r["split"] == s}) for s in ("train", "validation", "test")}, "settings": {"target": "average human correctness 0–5", "calibrated_signals": list(names), "ridge_alpha": 1.0, "ridge_features": list(names), "train_median": median}, "test_metrics": metrics, "test_predictions": detail, "note": "Later-split exact duplicate question/answer texts excluded. Paraphrase and student overlap not verified; student IDs unavailable. No IAEM completeness labels. Validation split unused. Ridge includes MiniLM."}


def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("--archive", default="data/mohler/original.zip")
    p.add_argument("--output-dir", default="data/mohler/prepared")
    p.add_argument("--local-files-only", action="store_true")
    a = p.parse_args()
    try:
        rows = prepare(a.archive)
        output = Path(a.output_dir)
        output.mkdir(parents=True, exist_ok=True)
        prepared = output / "mohler.jsonl"
        if prepared.exists():
            raise ValueError("Prepared file already exists; choose a new --output-dir")
        from sentence_transformers import SentenceTransformer
        model = SentenceTransformer(MODEL_ID, revision=MODEL_REVISION, device="cpu", local_files_only=a.local_files_only, trust_remote_code=False)
        result = run(rows, model)
        result["dataset"] = {"source": "https://aclanthology.org/attachments/P11-1076.Datasets.zip", "sha256": hashlib.sha256(Path(a.archive).read_bytes()).hexdigest(), "target": "mean human correctness 0–5", "student_identifiers": "not available"}
        result["model"] = {"id": MODEL_ID, "revision": MODEL_REVISION, "sentence_transformers_version": importlib.metadata.version("sentence-transformers"), "max_sequence_length": model.max_seq_length, "device": "cpu"}
        result["software"] = {"scikit_learn_version": importlib.metadata.version("scikit-learn")}
        prepared.write_text("".join(json.dumps(r, ensure_ascii=False)+"\n" for r in rows), encoding="utf-8")
        (output / "results.json").write_text(json.dumps(result, indent=2)+"\n", encoding="utf-8")
        print(json.dumps(result, indent=2))
    except (OSError, ValueError, KeyError, zipfile.BadZipFile, RuntimeError) as exc:
        p.exit(2, f"Error: {exc}\n")


if __name__ == "__main__":
    main()
