import unittest

from evaluate_expert_annotations import agreement, concept_agreement, evaluate_predictions, index_answers, validate_annotation


class ExpertAnnotationTests(unittest.TestCase):
    def setUp(self):
        self.case = {"answer_id": "a1", "question_id": "q1", "answer": "A stack is FIFO", "question": "What is a stack?", "reference": "Last in first out"}
        self.row = {"answer_id": "a1", "question_id": "q1", "rater_id": "r1", "reference_relation": "CONTRADICTION", "technical_contradiction": "YES", "contradiction_span": "FIFO", "concepts_supported": "", "concepts_missing": "", "concepts_contradicted": "q1_C01", "not_assessable_reason": "", "rationale": "FIFO conflicts with LIFO", "rubric_version": "concept-nli-v0.1-draft"}

    def test_valid_contradiction_and_span(self):
        self.assertTrue(validate_annotation(self.row, self.case, {"q1": {"q1_C01"}}, set(), "reviewer 1"))
        self.row["contradiction_span"] = "not present"
        with self.assertRaisesRegex(ValueError, "span"):
            validate_annotation(self.row, self.case, {"q1": {"q1_C01"}}, set(), "reviewer 1")

    def test_requires_all_agreed_concepts(self):
        self.row["concepts_contradicted"] = ""
        with self.assertRaisesRegex(ValueError, "every agreed concept"):
            validate_annotation(self.row, self.case, {"q1": {"q1_C01"}}, set(), "reviewer 1")

    def test_changed_source_rejected(self):
        self.row.update({"question": "wrong", "source_reference": self.case["reference"], "student_answer": self.case["answer"]})
        with self.assertRaisesRegex(ValueError, "source text changed"):
            index_answers([self.row], {"a1": self.case}, "reviewer")

    def test_agreement_excludes_na_and_reports_kappa(self):
        first = {"a": {"reference_relation":"ENTAILMENT"}, "b": {"reference_relation":"INSUFFICIENT"}, "c": {"reference_relation":"NOT_ASSESSABLE"}}
        second = {"a": {"reference_relation":"ENTAILMENT"}, "b": {"reference_relation":"CONTRADICTION"}, "c": {"reference_relation":"ENTAILMENT"}}
        result = agreement(first, second, "reference_relation", ("ENTAILMENT", "CONTRADICTION", "INSUFFICIENT"))
        self.assertEqual(result["assessable_pairs"], 2)
        self.assertEqual(result["excluded_not_assessable"], 1)
        self.assertEqual(result["agreement"], 0.5)

    def test_confusion_matrix_and_undefined_precision(self):
        result = evaluate_predictions(["ENTAILMENT", "CONTRADICTION"], ["ENTAILMENT", "ENTAILMENT"])
        self.assertEqual(result["confusion_matrix_expert_by_model"]["CONTRADICTION"]["ENTAILMENT"], 1)
        self.assertIsNone(result["per_class"]["CONTRADICTION"]["precision"])
        self.assertEqual(result["per_class"]["CONTRADICTION"]["recall"], 0)

    def test_concept_status_agreement(self):
        other = dict(self.row, concepts_contradicted="", concepts_missing="q1_C01")
        result = concept_agreement({"a1": self.row}, {"a1": other}, {"a1": self.case}, {"q1": {"q1_C01"}})
        self.assertEqual(result["assessable_concept_pairs"], 1)
        self.assertEqual(result["agreement"], 0.0)


if __name__ == "__main__":
    unittest.main()
