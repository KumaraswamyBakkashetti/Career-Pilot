"""Compare a reviewed transcript with a human reference using WER and CER."""
import argparse
import json
import re
from pathlib import Path


def normalize(value):
    return " ".join(re.findall(r"\w+", value.casefold(), flags=re.UNICODE))


def edit_distance(reference, hypothesis):
    previous = list(range(len(hypothesis) + 1))
    for i, ref in enumerate(reference, 1):
        current = [i]
        for j, hyp in enumerate(hypothesis, 1):
            current.append(min(previous[j] + 1, current[j-1] + 1, previous[j-1] + (ref != hyp)))
        previous = current
    return previous[-1]


def metrics(reference, hypothesis):
    ref, hyp = normalize(reference), normalize(hypothesis)
    if not ref:
        raise ValueError("Reference transcript must contain at least one word")
    words, predicted = ref.split(), hyp.split()
    return {"reference_words": len(words), "word_errors": edit_distance(words, predicted), "wer": edit_distance(words, predicted) / len(words), "reference_characters_including_spaces": len(ref), "character_errors": edit_distance(ref, hyp), "cer": edit_distance(ref, hyp) / len(ref), "normalization": "Unicode casefold; punctuation removed; whitespace collapsed; CER includes spaces"}


def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("--reference", required=True, help="Human-verified UTF-8 text file")
    p.add_argument("--transcript", required=True, help="JSON produced by transcribe.py")
    args = p.parse_args()
    try:
        reference = Path(args.reference).read_text(encoding="utf-8-sig")
        transcript = json.loads(Path(args.transcript).read_text(encoding="utf-8"))["transcript"]
        if not isinstance(transcript, str):
            raise ValueError("Transcript must be a string")
        print(json.dumps(metrics(reference, transcript), indent=2))
    except (OSError, KeyError, ValueError, json.JSONDecodeError) as exc:
        p.exit(2, f"Error: {exc}\n")


if __name__ == "__main__":
    main()
