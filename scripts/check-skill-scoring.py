"""Does the skill scoring separate good answers from bad ones? Needs Ollama.

Run from backend: .venv/Scripts/python.exe ../scripts/check-skill-scoring.py

The answers are synthetic: the developers wrote them, together with the key facts they are
scored against. This catches a scorer that stops working. It says nothing about accuracy on
real students, which needs real answers and independent human ratings.
"""

import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).parents[1] / "backend"))

from app.core.config import Settings
from app.modules.interview.feedback import evaluate
from app.modules.interview.llm import LanguageModel
from app.modules.interview.skill_questions import SKILL_QUESTIONS

KINDS = ("strong", "partial", "vague", "wrong")
# Skill, question number, then one answer of each kind.
ANSWERS = [
    (
        "skill_python",
        0,
        "A list keeps every element in memory, so I can index it and loop over it many times. A "
        "generator gives me one value at a time and only works it out when I ask, so it uses "
        "very little memory, but once it is used up I have to create it again. I would read a "
        "huge log file with a generator and keep a short list of users in a list.",
        "A list stores all the items in memory. A generator is written with yield.",
        "Both are useful in Python and I pick the best one depending on what the project needs.",
        "A generator is a list that is sorted automatically, so it is better for searching. A "
        "list can only hold numbers and strings.",
    ),
    (
        "skill_sql",
        0,
        "WHERE removes rows before they are grouped, and HAVING removes whole groups after GROUP "
        "BY. So if I need customers with more than five orders I write HAVING COUNT(*) > 5, "
        "because the count does not exist yet when WHERE runs. I put everything I can in WHERE, "
        "since then fewer rows have to be grouped.",
        "WHERE filters the rows and HAVING is used together with GROUP BY to filter groups.",
        "They are both for filtering data, which is really important when working with databases.",
        "HAVING is the older name for WHERE. WHERE works only on numbers and HAVING on text.",
    ),
    (
        "skill_rest",
        1,
        "I would return maybe fifty items per page with a maximum, and give the client a cursor "
        "for the next page. Simple offset paging is easier, but the database still reads all "
        "the skipped rows, so page one thousand is slow, and if somebody adds an item you can "
        "see the same one twice. The order has to be stable, so I sort by date and then id.",
        "I would add limit and offset parameters, so the client gets twenty items at a time.",
        "I would make sure the API is fast and easy to use, following best practices for REST.",
        "Paging means compressing the response with gzip so that all the items fit in one page.",
    ),
    (
        "skill_testing",
        2,
        "First I would run it a few hundred times to see how often it fails. Usually it is "
        "timing, like not waiting for a background job, or tests that share the same database "
        "rows and depend on the order they run in. I would fix that instead of adding a retry, "
        "because a retry hides a problem that users may also see.",
        "It could be a timing problem, where the test does not wait long enough for something.",
        "I would look into the test carefully and debug it until it is working properly again.",
        "Tests fail sometimes because the computer is warm, so I would run them only at night.",
    ),
    (
        "skill_git",
        1,
        "I would use git revert, which makes a new commit with the opposite change. The history "
        "stays the same, so the others just pull and carry on. If I used reset and pushed with "
        "force, their copies would not match the remote any more and they would get conflicts.",
        "I would use git revert on that commit and push it.",
        "I would undo it with Git and tell my team about it, because communication matters.",
        "I would delete the .git folder and clone again, and this removes the commit for "
        "everybody.",
    ),
    (
        "skill_linux",
        1,
        "Each file has read, write and execute permission for the owner, the group and everyone "
        "else. chmod 777 gives all of them to everyone, so any user or a hacked service could "
        "change the file. Normally the real problem is the wrong owner, so I would use chown or "
        "give the group only what it needs.",
        "There is read, write and execute permission. 777 means everyone can do everything.",
        "Permissions are important for security on Linux and you should always be careful.",
        "The number is the size limit of the file in kilobytes, so 777 makes the file too big.",
    ),
    (
        "skill_relational_modeling",
        0,
        "It is many to many, so I would add an enrolments table between them with student_id and "
        "course_id as foreign keys. The two together are the primary key, so nobody is enrolled "
        "twice in the same course. The grade and the enrolment date also go in that table.",
        "I would make a third table that has the student id and the course id.",
        "I would create the tables carefully so that all the student and course data is stored.",
        "I would add columns course1 to course50 to the students table, because joins are not "
        "possible between two tables.",
    ),
    (
        "skill_statistics",
        0,
        "When there are extreme values. If one person in a small town earns ten million, the "
        "mean income goes up a lot but the median, the person in the middle, hardly changes. "
        "The problem is that the median does not tell you how spread out the incomes are or "
        "that the very rich person exists.",
        "The median is the middle value, so it is better when there are outliers.",
        "It depends on the data, but both of them are very common and useful in statistics.",
        "The median is the most frequent value, so it is better when all the numbers are equal.",
    ),
]


def main() -> None:
    settings = Settings()
    model = LanguageModel(settings.interview_llm_model, settings.interview_llm_url)
    totals: dict[str, list[int]] = {kind: [] for kind in KINDS}
    print(f"{'skill':28}" + "".join(f"{kind:>9}" for kind in KINDS))
    for skill, number, *answers in ANSWERS:
        question = list(SKILL_QUESTIONS[skill])[number]
        row = f"{skill:28}"
        for kind, answer in zip(KINDS, answers, strict=True):
            turn = {"stage": "technical", "question": question, "answer": answer}
            checks = evaluate("Developer", [turn], model, (), ("technical",))["categories"][0][
                "checks"
            ]
            totals[kind].append(sum(check["met"] for check in checks))
            row += f"{totals[kind][-1]:>7}/4"
        print(row, flush=True)
    print(f"{'average':28}" + "".join(f"{sum(v) / len(v):>9.1f}" for v in totals.values()))
    passed = {kind: sum(value >= 3 for value in values) for kind, values in totals.items()}
    print(
        "Counted as answered well:", ", ".join(f"{k} {n}/{len(ANSWERS)}" for k, n in passed.items())
    )


if __name__ == "__main__":
    main()
