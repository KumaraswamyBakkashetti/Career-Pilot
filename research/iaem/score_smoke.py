"""Synthetic local scoring smoke test; not a validated accuracy benchmark.

Run: python score_smoke.py qwen2.5:3b
Examples and expected ranges are illustrative, not independently human-rated.
Results cannot validate a model for real interview scoring.
"""

import json
import sys
import time
import urllib.request

model = sys.argv[1] if len(sys.argv) > 1 else "qwen2.5:3b"
schema = {
    "type": "object",
    "properties": {
        "score": {"type": "integer", "minimum": 0, "maximum": 10},
        "evidence": {"type": "string"},
        "recommendation": {"type": "string"},
    },
    "required": ["score", "evidence", "recommendation"],
}
reference = (
    "An index helps locate rows faster, but needs extra storage and can slow "
    "writes because it must be maintained."
)
system = (
    "You are a strict interview practice evaluator. For technical assessment "
    "compare the answer to the supplied reference. Score 1-3 for a major "
    "contradiction, 4-6 for partial correct coverage, 7-8 mostly correct, "
    "9-10 complete and correct; 0 if no relevant answer. Equivalent valid "
    "wording counts. For English communication assess only organization and "
    "clarity of the words, not correctness, accent, identity, or "
    "pronunciation: 1-3 incomprehensible, 4-6 partially clear, 7-8 mostly "
    "clear, 9-10 exceptionally clear; 0 if insufficient. Say what to improve "
    "in one short sentence. Evidence must be an exact quote from the "
    "candidate answer, never from the reference. Return JSON."
)
cases = [
    (
        "index_correct",
        "technical",
        "What are index tradeoffs?",
        reference,
        (
            "Indexes make lookups faster, but they use disk space and can slow "
            "inserts and updates because the index must be maintained."
        ),
        7,
        10,
    ),
    (
        "index_wrong",
        "technical",
        "What are index tradeoffs?",
        reference,
        (
            "An index always makes every query and write faster, requires no extra "
            "storage and never needs maintenance."
        ),
        1,
        3,
    ),
    (
        "index_partial",
        "technical",
        "What are index tradeoffs?",
        reference,
        "Indexes can make lookups faster.",
        4,
        6,
    ),
    (
        "index_irrelevant",
        "technical",
        "What are index tradeoffs?",
        reference,
        "I like football and music.",
        0,
        0,
    ),
    (
        "auth_correct",
        "technical",
        "How do authentication and authorization differ?",
        (
            "Authentication verifies identity. Authorization determines what that "
            "identity is allowed to do."
        ),
        "Authentication establishes who you are, while authorization checks what you can access.",
        7,
        10,
    ),
    (
        "auth_reversed",
        "technical",
        "How do authentication and authorization differ?",
        (
            "Authentication verifies identity. Authorization determines what that "
            "identity is allowed to do."
        ),
        "Authentication grants access rights and authorization verifies who you are.",
        1,
        3,
    ),
    (
        "cache_wrong",
        "technical",
        "What are the benefits and risks of caching?",
        "Caching reduces latency and load but cached data can become stale and needs invalidation.",
        (
            "A cache can lower response time, but cached values never become stale, "
            "so invalidation is unnecessary."
        ),
        1,
        5,
    ),
    (
        "comm_clear_wrong",
        "communication",
        "What are index tradeoffs?",
        reference,
        (
            "An index always makes every query and write faster, requires no extra "
            "storage and never needs maintenance."
        ),
        7,
        10,
    ),
    (
        "comm_clear_right",
        "communication",
        "What are index tradeoffs?",
        reference,
        (
            "Indexes make lookups faster, but they use disk space and can slow "
            "inserts and updates because the index must be maintained."
        ),
        7,
        10,
    ),
    (
        "comm_confused",
        "communication",
        "What are index tradeoffs?",
        reference,
        "It that thing, um, maybe it, and then no, I mean, because, yes.",
        1,
        6,
    ),
    (
        "comm_brief",
        "communication",
        "Explain your experience.",
        None,
        "I do not know.",
        0,
        6,
    ),
]
for name, kind, question, ref, answer, low, high in cases:
    prompt = (
        system
        if kind == "technical"
        else (
            "You are an editor evaluating written clarity, not subject knowledge. "
            "Consider a response clear if its words form a coherent, understandable "
            "statement. Even a factual error can be clearly written. Example: The "
            "moon is made of cheese: clarity 8, although false. Example: I think, "
            "maybe, uh, it, then, no: clarity 3. Evaluate only the clarity and "
            "organization of the wording in the supplied transcript. Ignore the truth"
            " or correctness of its content. Do not infer accent, pronunciation, "
            "identity, education or spoken fluency. Score 1-3 incomprehensible, 4-6 "
            "partly clear, 7-8 clear, 9-10 exceptionally clear. Use 0 for "
            "insufficient text, including a response that says only I do not know. "
            "Quote exactly from the answer and give a brief wording improvement. "
            "Return JSON."
        )
    )
    data = {
        "model": model,
        "stream": False,
        "format": schema,
        "options": {"temperature": 0, "num_predict": 220},
        "messages": [
            {"role": "system", "content": prompt},
            {
                "role": "user",
                "content": json.dumps(
                    {
                        "category": kind,
                        "question": question,
                        "reference": ref,
                        "answer": answer,
                    }
                    if kind == "technical"
                    else {"category": kind, "answer": answer}
                ),
            },
        ],
    }
    req = urllib.request.Request(
        "http://127.0.0.1:11434/api/chat",
        data=json.dumps(data).encode(),
        headers={"Content-Type": "application/json"},
    )
    try:
        start = time.monotonic()
        opener = urllib.request.build_opener(urllib.request.ProxyHandler({}))
        with opener.open(req, timeout=180) as resp:
            value = json.loads(json.load(resp)["message"]["content"])
        score = value.get("score")
        quote = value.get("evidence", "")
        ok = (
            type(score) is int
            and low <= score <= high
            and (score == 0 or (bool(quote) and quote.casefold() in answer.casefold()))
        )
        print(
            json.dumps(
                {
                    "case": name,
                    "score": score,
                    "expected": [low, high],
                    "passes_illustrative_range_and_quote_check": ok,
                    "quote_grounded": bool(quote)
                    and quote.casefold() in answer.casefold(),
                    "feedback": value.get("recommendation"),
                    "seconds": round(time.monotonic() - start, 1),
                }
            ),
            flush=True,
        )
    except (OSError, TimeoutError, ValueError, KeyError, TypeError) as ex:
        print(json.dumps({"case": name, "error": type(ex).__name__}), flush=True)
