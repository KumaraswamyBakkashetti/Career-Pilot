"""Opening technical questions for one skill each, with the facts a good answer contains.

A small local model often drifts: asked to test Python, it asked about database indexes. The
answer would then count as evidence for the wrong skill, so the opening question comes from
skill_questions.json. Knowing the question also makes scoring fairer, because an answer is
checked against facts about that question and not only against general advice.
"""

import json
from collections.abc import Sequence
from pathlib import Path
from typing import NamedTuple


class KeyFact(NamedTuple):
    label: str
    criterion: str


def _load() -> dict[str, dict[str, tuple[KeyFact, ...]]]:
    path = Path(__file__).with_suffix(".json")
    skills = json.loads(path.read_text(encoding="utf-8"))["skills"]
    return {
        skill: {item["question"]: tuple(KeyFact(**f) for f in item["key_facts"]) for item in items}
        for skill, items in skills.items()
    }


SKILL_QUESTIONS = _load()


def question_for(skill_id: str, asked_newest_first: Sequence[str]) -> str | None:
    """A question this student has not had yet, or else the one asked longest ago."""
    questions = SKILL_QUESTIONS.get(skill_id)
    return least_recent(tuple(questions), asked_newest_first) if questions else None


def least_recent(questions: Sequence[str], asked_newest_first: Sequence[str]) -> str:
    age = {question: index for index, question in reversed(list(enumerate(asked_newest_first)))}
    return max(questions, key=lambda question: age.get(question, len(asked_newest_first)))


def key_facts(question: str) -> tuple[KeyFact, ...]:
    for questions in SKILL_QUESTIONS.values():
        if question in questions:
            return questions[question]
    return ()
