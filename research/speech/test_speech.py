import unittest
from types import SimpleNamespace
from unittest.mock import patch

from evaluate import edit_distance, metrics
from transcribe import transcribe


class SpeechTests(unittest.TestCase):
    def test_edit_distance_insertion_deletion_substitution(self):
        self.assertEqual(edit_distance(["a", "b"], ["a", "c", "d"]), 2)
        self.assertEqual(edit_distance([], ["x"]), 1)

    def test_wer_cer_normalization_and_empty_reference(self):
        self.assertEqual(metrics("Hello, WORLD!", "hello world")["wer"], 0)
        self.assertEqual(metrics("one two", "one three")["wer"], 0.5)
        self.assertEqual(metrics("one two", "")["wer"], 1.0)
        with self.assertRaises(ValueError):
            metrics("?!", "answer")

    def test_segment_generator_is_consumed_and_metadata_returned(self):
        class FakeModel:
            def transcribe(self, path, **kwargs):
                self.kwargs = kwargs
                return iter([SimpleNamespace(start=0.0, end=1.0, text=" Hello"), SimpleNamespace(start=1.0, end=2.0, text=" world ")]), SimpleNamespace(language="en", language_probability=0.9)
        model = FakeModel()
        with patch("transcribe.inspect_audio", return_value=2.0):
            result = transcribe(model, "fake.wav", "en")
        self.assertEqual(result["transcript"], "Hello world")
        self.assertEqual(len(result["segments"]), 2)
        self.assertEqual(model.kwargs["language"], "en")

    def test_worker_falls_back_to_an_installed_model(self):
        import interview_worker

        def load(name, **_kwargs):
            if name != "base":
                raise OSError("not installed")
            return name

        with patch("interview_worker.WhisperModel", side_effect=load):
            models = interview_worker.load_models()
        self.assertEqual(models["final"], ("base", "base"))
        self.assertEqual(models["preview"], ("base", "base"))
        self.assertEqual(interview_worker.handle({"warm": True}, models), {"ready": True, "model": "base"})
        with patch("interview_worker.WhisperModel", side_effect=OSError("none")):
            with self.assertRaises(RuntimeError):
                interview_worker.load_models()


if __name__ == "__main__":
    unittest.main()
