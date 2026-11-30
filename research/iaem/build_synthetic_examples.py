"""Populate a separate pilot workbook with synthetic, illustrative examples."""
import json
from pathlib import Path

from openpyxl import load_workbook
from openpyxl.styles import Alignment, Font, PatternFill

ROOT = Path(__file__).resolve().parents[2]
SOURCE = ROOT / "outputs/iaem-pilot/CareerPilot_IAEM_Pilot.xlsx"
OUTPUT = ROOT / "outputs/iaem-pilot/CareerPilot_IAEM_100_Synthetic_Examples.xlsx"
bank = json.loads((Path(__file__).parent / "questions.json").read_text(encoding="utf-8"))
workbook = load_workbook(SOURCE)
answers = workbook["Answers"]
reviewers = [workbook["Reviewer 1"], workbook["Reviewer 2"]]
adjudication = workbook["Adjudication"]
examples = [
    ("reference", 5, 5, "Reference-based response; draft labels only."),
    ("partial", 4, 2, "Mentions a limited concept; accuracy depends on context."),
    ("negation", 1, 1, "Negates the supplied reference; assess for technical nuance."),
    ("irrelevant", 1, 1, "Does not answer the question; draft rubric requires rater review."),
    ("unknown", "NA", "NA", "No substantive answer; marked not assessable for the pilot."),
]

for index, question in enumerate(bank["questions"]):
    split = "train" if index < 12 else "validation" if index < 16 else "test"
    first = question["reference"].split(";")[0].split(", but")[0]
    texts = {
        "reference": question["reference"],
        "partial": first if first != question["reference"] else "One relevant term is " + question["concepts"][0][0] + ".",
        "negation": "I believe the following is false: " + question["reference"],
        "irrelevant": "I would start by asking the team about their project schedule.",
        "unknown": "I don't know.",
    }
    for j, (kind, correctness, completeness, rationale) in enumerate(examples, 1):
        number = index * 5 + j
        answer_id = f"synthetic_answer_{number:03d}"
        student_id = f"synthetic_student_{number:03d}"
        answers.append([answer_id, student_id, question["id"], texts[kind], "Not applicable", "synthetic", split])
        for rid, ws in enumerate(reviewers, 1):
            # These are simulated labels, not independent expert judgments.
            c = 3 if kind == "partial" and rid == 2 else correctness
            ws.append([answer_id, f"synthetic_rater_{rid}", "v0.1-draft", c, completeness, "No substantive answer" if kind == "unknown" else "", "SYNTHETIC EXAMPLE: " + rationale])
        adjudication.append([answer_id, "synthetic_adjudicator", "v0.1-draft", correctness, completeness, "SYNTHETIC illustrative resolution; no human review.", "synthetic_illustrative"])

instructions = workbook["Instructions"]
instructions.insert_rows(2)
instructions.cell(2, 1, "SYNTHETIC ONLY")
instructions.cell(2, 2, "100 fictional records and simulated ratings. These are not participant answers, independent human annotations, or research ground truth. Review each label before using even for demonstrations.")
for cell in instructions[2]:
    cell.fill = PatternFill("solid", fgColor="FFF2CC")
    cell.font = Font(bold=True, color="7A4B00")
    cell.alignment = Alignment(wrap_text=True, vertical="top")
instructions.row_dimensions[2].height = 45
OUTPUT.parent.mkdir(parents=True, exist_ok=True)
workbook.save(OUTPUT)
check = load_workbook(OUTPUT)
assert check["Answers"].max_row == 101
assert all(check["Answers"].cell(i, 6).value == "synthetic" for i in range(2, 102))
assert all(check["Adjudication"].cell(i, 7).value == "synthetic_illustrative" for i in range(2, 102))
print(f"Created {OUTPUT}; 100 synthetic answers and 200 simulated ratings.")
