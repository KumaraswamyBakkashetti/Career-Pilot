import unittest

from mohler_concept_nli import content_coverage, evaluate


class ConceptNliTests(unittest.TestCase):
    def test_content_words_ignore_stop_words(self):
        self.assertEqual(content_coverage("the tree", "the height of the tree"), 0.5)
        self.assertEqual(content_coverage("the", "the of"), 0.0)

    def test_calibration_and_nli_label_order(self):
        class Encoder:
            def encode(self, texts, **kwargs):
                return [[1.0, 0.0] if "good" in t else [0.0, 1.0] for t in texts]
        class Nli:
            def predict(self, pairs, **kwargs):
                return [[0, 5, 0] if a == "good" else [5, 0, 0] for a, _ in pairs]
        rows = [
            {"answer_id":"a", "question_id":"q1", "answer":"good", "reference":"good", "split":"train", "score_correctness_0_5":5},
            {"answer_id":"b", "question_id":"q1", "answer":"bad", "reference":"good", "split":"train", "score_correctness_0_5":0},
            {"answer_id":"c", "question_id":"q2", "answer":"bad", "reference":"good", "split":"test", "score_correctness_0_5":5},
        ]
        result = evaluate(rows, Encoder(), Nli())
        prediction = result["test_predictions"][0]
        self.assertGreater(prediction["signals"]["nli_contradiction"], 0.9)
        self.assertAlmostEqual(prediction["predictions"]["nli_contradiction"], 0.0)
        self.assertEqual(result["test_metrics"]["nli_contradiction"]["mae"], 5.0)
        self.assertEqual(result["test_metrics"]["content_nli"]["n"], 1)


if __name__ == "__main__":
    unittest.main()
