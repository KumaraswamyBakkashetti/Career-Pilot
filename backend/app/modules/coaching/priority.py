"""Which skill to practise next: a fixed, readable rule.

It is also the baseline that a learned priority model (Model 1) has to beat. The weights are
the team's starting proposal and have not been checked against expert rankings yet, so any
change to them needs a new RULE_VERSION.
"""

from collections.abc import Sequence
from datetime import datetime, timedelta
from typing import Literal

from pydantic import BaseModel

from app.modules.student.models import GapItem

RULE_VERSION = "priority-rules-v1"
GOOD_SHARE = 0.75
REFRESH_AFTER = timedelta(days=60)

State = Literal["NOT_TESTED", "NEEDS_PRACTICE", "UNSETTLED", "REFRESH", "ANSWERED_WELL"]

IMPORTANCE_WEIGHT = {"CORE": 3, "EXPECTED": 2, "OPTIONAL": 1, "UNSPECIFIED": 1}
NEED_WEIGHT: dict[State, int] = {
    "NEEDS_PRACTICE": 3,
    "UNSETTLED": 2,
    "NOT_TESTED": 2,
    "REFRESH": 1,
    "ANSWERED_WELL": 0,
}
# On a tie, start with the skill we know least about.
KNOWN_LEAST_FIRST = {"UNVERIFIED": 0, "PARTIALLY_SUPPORTED": 1, "SUPPORTED": 2}


class Observation(BaseModel):
    """What the checklist found in one interview about one skill. Not a proficiency level."""

    session_id: str
    observed_at: datetime
    met: int
    total: int
    missing: list[str]


class RankedSkill(BaseModel):
    skill_id: str
    skill_name: str
    importance: str
    resume_status: str
    state: State
    priority: int
    observations: list[Observation]


def _good(item: Observation) -> bool:
    return item.met >= GOOD_SHARE * item.total


def skill_state(newest_first: Sequence[Observation], now: datetime) -> State:
    """An untested skill stays unknown. It is never treated as a weak one."""
    if not newest_first:
        return "NOT_TESTED"
    latest = newest_first[0]
    if len(newest_first) > 1 and _good(latest) != _good(newest_first[1]):
        return "UNSETTLED"
    if not _good(latest):
        return "NEEDS_PRACTICE"
    return "REFRESH" if now - latest.observed_at > REFRESH_AFTER else "ANSWERED_WELL"


def rank(
    requirements: Sequence[GapItem], evidence: dict[str, list[Observation]], now: datetime
) -> list[RankedSkill]:
    ranked = []
    for item in requirements:
        observations = sorted(
            evidence.get(item.skill_id, []), key=lambda seen: seen.observed_at, reverse=True
        )
        state = skill_state(observations, now)
        ranked.append(
            RankedSkill(
                skill_id=item.skill_id,
                skill_name=item.skill_name,
                importance=item.importance,
                resume_status=item.status,
                state=state,
                priority=IMPORTANCE_WEIGHT[item.importance] * NEED_WEIGHT[state],
                observations=observations,
            )
        )
    return sorted(
        ranked,
        key=lambda skill: (
            -skill.priority,
            KNOWN_LEAST_FIRST[skill.resume_status],
            skill.skill_name.casefold(),
        ),
    )
