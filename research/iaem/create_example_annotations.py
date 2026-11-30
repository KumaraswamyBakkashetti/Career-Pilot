"""Create a separate illustrative annotation copy; never alter real reviewers' files."""
import csv
import json
import shutil
from pathlib import Path

SOURCE = Path("data/mohler/expert_pilot_v1")
TARGET = Path("data/mohler/expert_pilot_demo_v1")
VERSION = "concept-nli-v0.1-draft"
LABELS = {
    "8.1.23": ("INSUFFICIENT", "8.1_C01", "8.1_C02", "Access to the last element is mentioned, but removal order is not stated."),
    "8.1.26": ("ENTAILMENT", "8.1_C01;8.1_C02", "", "Describes a container and explicitly says last-in-first-out."),
    "8.1.2": ("INSUFFICIENT", "8.1_C01", "8.1_C02", "Describes element storage but not last-in-first-out removal."),
    "8.1.8": ("ENTAILMENT", "8.1_C01;8.1_C02", "", "States elements are stored and the last inserted is first removed."),
    "8.1.11": ("ENTAILMENT", "8.1_C01;8.1_C02", "", "Names a data structure for elements and explicitly mentions last-in-first-out."),
    "8.1.17": ("ENTAILMENT", "8.1_C01;8.1_C02", "", "Describes a storage ADT and last-in-first-out ordering."),
}


def read(path):
    with path.open(encoding="utf-8-sig", newline="") as f:
        reader = csv.DictReader(f)
        return reader.fieldnames, list(reader)


def write(path, headers, rows):
    with path.open("w", encoding="utf-8-sig", newline="") as f:
        writer = csv.DictWriter(f, fieldnames=headers)
        writer.writeheader()
        writer.writerows(rows)


def main():
    if TARGET.exists():
        raise SystemExit("Demo directory already exists; preserve existing files.")
    for sub in ("reviewer_1", "reviewer_2"):
        _, original = read(SOURCE / sub / "answer_annotations.csv")
        if any(row["rater_id"] or row["reference_relation"] or row["technical_contradiction"] for row in original):
            raise SystemExit("Source has reviewer labels; generate a fresh blank pilot before creating a demo.")
    for filename in ("adjudication_template.csv", "concept_consensus_template.csv"):
        _, original = read(SOURCE / "coordinator_private" / filename)
        if any(row["review_status"] not in ("", "UNREVIEWED") for row in original):
            raise SystemExit("Source has coordinator labels; generate a fresh blank pilot before creating a demo.")
    # Copy only source templates, never prior reports or user-filled annotations.
    for sub in ("reviewer_1", "reviewer_2", "coordinator_private"):
        (TARGET / sub).mkdir(parents=True, exist_ok=True)
    for sub in ("reviewer_1", "reviewer_2"):
        for name in ("question_concepts.csv", "answer_annotations.csv"):
            shutil.copyfile(SOURCE / sub / name, TARGET / sub / name)
    for name in ("manifest.json", "concept_consensus_template.csv", "adjudication_template.csv"):
        shutil.copyfile(SOURCE / "coordinator_private" / name, TARGET / "coordinator_private" / name)
    manifest_path = TARGET / "coordinator_private/manifest.json"
    manifest = json.loads(manifest_path.read_text(encoding="utf-8"))
    manifest["status"] = "DEMO_ILLUSTRATIVE_LABELS_NOT_EXPERT_REVIEWED"
    manifest["warning"] = "Demo labels are illustrative and simulated, not independent expert reviews or research ground truth."
    manifest_path.write_text(json.dumps(manifest, indent=2) + "\n", encoding="utf-8")
    concept_path = TARGET / "coordinator_private/concept_consensus_template.csv"
    headers, rows = read(concept_path)
    rows = [r for r in rows if r["question_id"] != "8.1"]
    for cid, definition in (("8.1_C01", "A stack stores elements"), ("8.1_C02", "Last inserted is first removed (LIFO)")):
        row = {key: "" for key in headers}
        row.update(question_id="8.1", adjudicator_id="demo_not_expert", reference_suitability="SUITABLE", concept_id=cid, concept_definition=definition, rubric_version=VERSION, review_status="ADJUDICATED")
        rows.append(row)
    write(concept_path, headers, rows)
    for number in (1, 2):
        path = TARGET / f"reviewer_{number}/answer_annotations.csv"
        headers, rows = read(path)
        for row in rows:
            if row["answer_id"] in LABELS:
                relation, supported, missing, explanation = LABELS[row["answer_id"]]
                row.update(rater_id=f"demo_rater_{number}", reference_relation=relation, technical_contradiction="NO", concepts_supported=supported, concepts_missing=missing, concepts_contradicted="", rationale="ILLUSTRATIVE, NOT EXPERT-REVIEWED: " + explanation, rubric_version=VERSION)
        write(path, headers, rows)
    path = TARGET / "coordinator_private/adjudication_template.csv"
    headers, rows = read(path)
    for row in rows:
        if row["answer_id"] in LABELS:
            relation, supported, missing, explanation = LABELS[row["answer_id"]]
            row.update(adjudicator_id="demo_not_expert", reference_relation=relation, technical_contradiction="NO", concepts_supported=supported, concepts_missing=missing, concepts_contradicted="", rationale="ILLUSTRATIVE, NOT EXPERT-REVIEWED: " + explanation, rubric_version=VERSION, review_status="ADJUDICATED")
    write(path, headers, rows)
    print(f"Created {TARGET}: six illustrative records, not expert review.")


if __name__ == "__main__":
    main()
