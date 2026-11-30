import unittest
from pathlib import Path

from mohler_benchmark import lexical_signals, prepare, run


class MohlerTests(unittest.TestCase):
    def test_lexical_overlap_and_shared_test_set(self):
        self.assertEqual(lexical_signals("A CAT", "cat dog"), 0.5)
        self.assertEqual(lexical_signals("cat", ""), 0.0)
        class FakeModel:
            def encode(self, texts, **kwargs):
                return [[1.0, 0.0] if "cat" in text else [0.0, 1.0] for text in texts]
        rows = [
            {"answer_id":"a", "question_id":"q1", "answer":"cat", "reference":"cat", "split":"train", "score_correctness_0_5":5},
            {"answer_id":"b", "question_id":"q1", "answer":"dog", "reference":"cat", "split":"train", "score_correctness_0_5":1},
            {"answer_id":"c", "question_id":"q2", "answer":"cat", "reference":"cat", "split":"test", "score_correctness_0_5":5},
        ]
        result = run(rows, FakeModel())
        self.assertEqual(result["test_metrics"]["minilm"]["n"], 1)
        self.assertEqual(result["test_metrics"]["tfidf"]["n"], 1)
        self.assertAlmostEqual(result["test_metrics"]["minilm"]["mae"], 0.0)
        self.assertEqual(result["test_predictions"][0]["answer_id"], "c")

    def test_original_archive_split_and_scores(self):
        archive = Path(__file__).parent / "data/mohler/original.zip"
        if not archive.exists():
            self.skipTest("Original dataset not downloaded")
        rows = prepare(archive)
        self.assertEqual(len(rows), 2223)
        self.assertTrue(all(0 <= r["score_correctness_0_5"] <= 5 for r in rows))
        self.assertTrue(all(r["student_id"] is None for r in rows))
        for field in ("question", "answer"):
            splits = {}
            for r in rows:
                key = r[field].casefold()
                if key in splits:
                    self.assertEqual(splits[key], r["split"])
                splits[key] = r["split"]


if __name__ == "__main__":
    unittest.main()
