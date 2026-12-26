# ADR-007: Interview results decide what to practise next

**Status:** accepted; the weights, questions and key facts are drafts for the team to review

The app scored interviews but forgot which skill a question had tested, so results could not change any recommendation. Now each result counts as evidence for one skill, and that evidence reorders the plan.

- **One skill per technical round.** The student picks it, or takes the first one in the plan. Follow-ups stay on the same skill.
- **Written opening questions.** Asked for a Python question, the local model asked about database indexes, which would have credited the wrong skill. Opening questions now come from `skill_questions.json`, three per skill, and a retry gets a different one. For a skill without questions, the model writes one, and it counts only if it names the skill.
- **Key facts.** Each written question has four facts that a good answer contains, and the technical score counts those. General checks, such as "explains how it works", gave a strong answer about Git the same score as a vague one.
- **Evidence is read from the interviews.** There is no second copy. Correcting an answer or deleting an interview removes its evidence at once.
- **A fixed rule ranks the skills** (`priority-rules-v1`): importance (core 3, expected 2, other 1) times need (practise again 3, mixed or not tested 2, answered well over 60 days ago 1, answered well 0). Three of four checks counts as answered well. Ties start with the skill we know least about. "Not tested" is never treated as weak.

This rule is also the baseline for the research priority model. A learned model has to beat it on expert rankings, which do not exist yet.

## How far to trust the scores

`scripts/check-skill-scoring.py` scores four synthetic answers to each of eight questions that were not used to choose this design. With `qwen2.5:1.5b`:

| Answer | Average checks met | Counted as answered well |
| --- | --- | --- |
| Strong | 3.1 of 4 | 7 of 8 |
| Partial | 2.8 of 4 | 5 of 8 |
| Vague | 1.5 of 4 | 1 of 8 |
| Confident but wrong | 0.8 of 4 | 0 of 8 |

The developers wrote the answers and the facts, so this is a sanity check, not a measure of accuracy. One strong answer got 0 of 4 because the model did not recognise its wording, and partial answers often pass. The app therefore calls results practice estimates and shows no skill level.

**Known limits:** an interview tests one skill. Question difficulty is not recorded. Results are compared across different questions. The graph has no prerequisites, so the plan cannot say what to learn first.
