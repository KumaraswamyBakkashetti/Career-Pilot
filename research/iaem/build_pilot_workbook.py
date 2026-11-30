"""Create a blank offline pilot workbook from the local draft question bank."""
import json
from pathlib import Path

from openpyxl import Workbook, load_workbook
from openpyxl.styles import Alignment, Font, PatternFill
from openpyxl.utils import get_column_letter
from openpyxl.worksheet.datavalidation import DataValidation

ROOT = Path(__file__).resolve().parents[2]
OUTPUT = ROOT / "outputs" / "iaem-pilot" / "CareerPilot_IAEM_Pilot.xlsx"
BANK = json.loads((Path(__file__).parent / "questions.json").read_text(encoding="utf-8"))

wb = Workbook()
wb.remove(wb.active)


def sheet(name, headers, widths):
    ws = wb.create_sheet(name)
    ws.append(headers)
    ws.freeze_panes = "A2"
    ws.auto_filter.ref = f"A1:{get_column_letter(len(headers))}501"
    ws.row_dimensions[1].height = 28
    for cell in ws[1]:
        cell.fill = PatternFill("solid", fgColor="26384E")
        cell.font = Font(name="Calibri", bold=True, color="FFFFFF", size=10)
        cell.alignment = Alignment(vertical="center", wrap_text=True)
    for index, width in enumerate(widths, 1):
        ws.column_dimensions[get_column_letter(index)].width = width
    ws.sheet_view.showGridLines = False
    return ws


def choices(ws, cell_range, values):
    validation = DataValidation(type="list", formula1='"' + ",".join(values) + '"', allow_blank=True)
    validation.error = "Choose a value from the list."
    validation.errorTitle = "Invalid value"
    validation.showErrorMessage = True
    validation.errorStyle = "stop"
    ws.add_data_validation(validation)
    validation.add(cell_range)


answers = sheet("Answers", ["answer_id", "student_id", "question_id", "answer", "assistance", "origin", "split"], [20, 20, 24, 65, 30, 16, 16])
choices(answers, "E2:E501", ["No outside assistance", "Course notes or documentation", "Another person", "AI tool", "Prefer not to say"])
choices(answers, "F2:F501", ["human", "synthetic"])
choices(answers, "G2:G501", ["train", "validation", "test", "unassigned"])
for name in ("Reviewer 1", "Reviewer 2"):
    ws = sheet(name, ["answer_id", "rater_id", "rubric_version", "correctness", "completeness", "not_assessable_reason", "rationale"], [20, 20, 20, 18, 18, 36, 65])
    for col in ("D", "E"):
        choices(ws, f"{col}2:{col}501", ["1", "2", "3", "4", "5", "NA"])
adjudication = sheet("Adjudication", ["answer_id", "adjudicator_id", "rubric_version", "correctness", "completeness", "decision_rationale", "label_source"], [20, 20, 20, 18, 18, 65, 24])
for col in ("D", "E"):
    choices(adjudication, f"{col}2:{col}501", ["1", "2", "3", "4", "5", "NA"])
choices(adjudication, "G2:G501", ["human_adjudicated"])
questions = sheet("Questions", ["question_id", "domain", "question", "reference_answer", "expected_concepts", "review_status"], [24, 18, 55, 72, 65, 25])
for q in BANK["questions"]:
    questions.append([q["id"], q["domain"], q["question"], q["reference"], "; ".join(" / ".join(group) for group in q["concepts"]), "Draft - review required"])
for row in questions.iter_rows(min_row=2, max_row=questions.max_row):
    for cell in row:
        cell.alignment = Alignment(vertical="top", wrap_text=True)
    questions.row_dimensions[row[0].row].height = 52
rubric = sheet("Rubric", ["score", "correctness", "completeness"], [15, 70, 70])
for row in [
    [1, "Central technical claim is wrong or contradicted.", "Addresses none or almost none of the essential concepts."],
    [2, "Some correct content, but major technical errors remain.", "Addresses a small portion of essential concepts."],
    [3, "Core claim correct but contains a substantive error or uncertainty.", "Addresses some essential concepts but misses important ones."],
    [4, "Mostly accurate, with a minor error or imprecision.", "Addresses most essential concepts with a meaningful omission."],
    [5, "Relevant claims are technically accurate, with no material error.", "Covers all essential concepts at the expected level."],
    ["NA", "Not assessable; record reason.", "Not assessable; record reason."],
]:
    rubric.append(row)
instructions = sheet("Instructions", ["step", "instruction"], [24, 110])
for row in [
    ["Approval", "Complete applicable research approval and all form placeholders before recruitment."],
    ["Collection", "Use pseudonymous student IDs and one answer per row. Store consent records and identity mappings separately with restricted access."],
    ["Reference", "Question bank and rubric are draft v0.1 and require qualified technical review."],
    ["Blinding", "Give each reviewer a separate copy containing only assigned answers, questions and rubric. Do not share the combined workbook during independent rating."],
    ["Ratings", "Enter 1–5 or NA per dimension, a reason for NA, and an independent rationale. Preserve original ratings."],
    ["Adjudication", "Review disagreements separately; document final score and rationale. Never overwrite individual ratings."],
    ["Split", "Keep questions, students and near-duplicates disjoint across train/validation/test. A fully crossed pilot requires excluding cross-boundary rows or collecting more questions and participants."],
    ["Export", "Map adjudicated ratings into the IAEM JSONL contract. Convert NA to null and verify answer IDs."],
    ["Privacy", "Keep workbook access-controlled. Do not include names, email, contact mappings or consent details."],
]:
    instructions.append(row)
for row in instructions.iter_rows(min_row=2):
    for cell in row:
        cell.alignment = Alignment(vertical="top", wrap_text=True)
    instructions.row_dimensions[row[0].row].height = 43
OUTPUT.parent.mkdir(parents=True, exist_ok=True)
wb.save(OUTPUT)
check = load_workbook(OUTPUT)
assert check.sheetnames == ["Answers", "Reviewer 1", "Reviewer 2", "Adjudication", "Questions", "Rubric", "Instructions"]
assert check["Questions"].max_row == 21
assert len(check["Reviewer 1"].data_validations.dataValidation) == 2
assert check["Answers"].max_row == 1
print(f"Created and checked {OUTPUT}")
