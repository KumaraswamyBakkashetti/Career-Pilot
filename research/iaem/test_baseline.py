import json
import unittest
from pathlib import Path
from unittest.mock import patch

from baseline import coverage, evaluate, load_data, tfidf_similarity
from minilm_baseline import evaluate_semantic


ROOT = Path(__file__).parent


class BaselineTests(unittest.TestCase):
    def test_concept_matching_respects_word_boundaries(self):
        self.assertEqual(coverage("A python list", [["python"], ["list"]]), 1.0)
        self.assertEqual(coverage("A pythonista", [["python"]]), 0.0)

    def test_tfidf_identical_and_empty(self):
        self.assertAlmostEqual(tfidf_similarity("hello world", "hello world", ["hello"]), 1.0)
        self.assertEqual(tfidf_similarity("", "hello", ["hello"]), 0.0)

    def test_synthetic_evaluation_and_explicit_opt_in(self):
        bank_path = ROOT / "questions.json"
        data_path = ROOT / "data/answers.synthetic.jsonl"
        with self.assertRaises(ValueError):
            load_data(bank_path, data_path)
        bank, questions, rows = load_data(bank_path, data_path, True)
        result = evaluate(bank, questions, rows)
        self.assertEqual(result["test_count"], 4)
        self.assertEqual(result["metrics"]["median_correctness"]["n"], 4)
        self.assertIn("synthetic", result["warning"])

    def test_question_and_student_leakage_rejected(self):
        original = [json.loads(line) for line in (ROOT / "data/answers.synthetic.jsonl").read_text(encoding="utf-8").splitlines()]
        for key in ("question_id", "student_id"):
            rows = [dict(row) for row in original]
            rows[-1][key] = rows[0][key]
            original_read = Path.read_text
            def read_text(path, *args, **kwargs):
                if path.name == "injected.jsonl":
                    return "\n".join(json.dumps(row) for row in rows)
                return original_read(path, *args, **kwargs)
            with patch.object(Path, "read_text", read_text):
                with self.assertRaisesRegex(ValueError, "Split leakage"):
                    load_data(ROOT / "questions.json", ROOT / "injected.jsonl", True)

    def test_semantic_calibration_uses_training_labels_only(self):
        class FakeEncoder:
            def encode(self, texts, **kwargs):
                return [[1.0, 0.0] if "fast" in text else [0.0, 1.0] for text in texts]

        bank = {"version": "test"}
        questions = {"q1": {"reference": "fast"}, "q2": {"reference": "fast"}}
        rows = [
            {"split": "train", "answer": "fast", "question_id": "q1", "completeness": 5, "origin": "synthetic"},
            {"split": "train", "answer": "slow", "question_id": "q1", "completeness": 1, "origin": "synthetic"},
            {"split": "test", "answer_id": "a", "answer": "fast", "question_id": "q2", "completeness": 1, "origin": "synthetic"},
        ]
        result = evaluate_semantic(bank, questions, rows, FakeEncoder())
        self.assertAlmostEqual(result["test_predictions"][0]["similarity"], 1.0)
        self.assertAlmostEqual(result["test_predictions"][0]["completeness_prediction"], 5.0)
        self.assertEqual(result["metrics"]["completeness_mae"], 4.0)


if __name__ == "__main__":
    unittest.main()
