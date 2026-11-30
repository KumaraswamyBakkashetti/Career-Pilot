# Expert concept and contradiction pilot protocol — draft v0.1

The generated package is **unreviewed**. Two technically qualified reviewers must independently complete it; expert status, decisions, adjudication, and agreement cannot be invented. It uses the previous Mohler validation assignment, not a new independent test set. The sample is stratified by source score, so it is not representative of the original distribution. Student IDs are unavailable. Review permissions and the source archive's terms before circulating its text or publishing derived material.

## Stage 1: question and concept review

Each reviewer independently opens their own `question_concepts.csv`. Review the question and source reference. Enter a pseudonymous reviewer ID, suitability (`SUITABLE`, `NEEDS_REVISION`, or `NOT_ASSESSABLE`), atomic necessary concepts, accepted alternate explanations, ambiguity, and a rationale with authoritative technical source where practical. Do not assume the source reference is complete or uniquely correct. Use stable concept IDs such as `8.1_C01`; agree on definitions and IDs during adjudication before Stage 2. A coordinator preserves both raw reviews and records the agreed concept list and rubric version separately. If a question is unsuitable, mark its answers `NOT_ASSESSABLE` until a documented correction is agreed; never silently change the source reference.

## Stage 2: blinded answer annotation

Supply both reviewers the same adjudicated concept definitions and their own separate `answer_annotations.csv`. Do not show Mohler grades, model predictions, or the other reviewer's annotations. Use the original student answer as the premise and the source reference as the hypothesis, consistent with the current NLI experiment. The relation concerns the **whole reference**, not merely topical similarity:

- `ENTAILMENT`: the answer supports the full reference under the agreed context.
- `CONTRADICTION`: the answer makes a clear claim incompatible with the reference. Missing a concept is not contradiction.
- `INSUFFICIENT`: the answer neither establishes nor clearly contradicts the entire reference; includes partial, irrelevant and uncertain responses when assessable.
- `NOT_ASSESSABLE`: the question/reference is unsuitable, the text cannot be interpreted, or an annotator cannot judge; record the reason.

Separately label `technical_contradiction` as `YES`, `NO`, or `NOT_ASSESSABLE`: does the answer contain a clearly false technical claim relative to the reviewed rubric? It may be `YES` even if the whole-reference relation is `INSUFFICIENT`; it is not the same label as NLI reference contradiction. For `YES` or `CONTRADICTION`, copy a concise answer span and explain the conflict. A wrong omission or low source grade does not automatically imply contradiction.

For each approved concept ID, list it in the relevant semicolon-separated field: `concepts_supported`, `concepts_missing`, or `concepts_contradicted`. Use each ID at most once. Mark `NOT_ASSESSABLE` and give a reason if the evidence is ambiguous or the concept rubric is unusable. Consider synonyms and technically correct alternate explanations. Do not infer proficiency or compare stylistic polish.

## Stage 3: quality and adjudication

Raters submit separate files to the coordinator, who checks every ID, allowed value, concept ID, span, and rationale. Record independent labels unchanged. Calculate agreement on assessable overlaps, separately for whole-reference relation and binary technical contradiction; report a confusion matrix and class counts, and use Cohen's kappa with uncertainty only where sample size and label distribution permit. Examine disagreements first; a small pilot cannot establish reliability or generalization. Adjudicate in `coordinator_private/adjudication_template.csv`, recording the adjudicator, agreed values, rationale, and status. Adjudication must not overwrite independent labels. Keep original source scores and model predictions hidden until annotation is frozen.

## Model evaluation after review

Freeze adjudicated question definitions, independent labels, adjudication, version, and a checksum. For whole-reference NLI, evaluate the NLI argmax or a **predeclared validation-selected threshold** against the adjudicated three-way relation; report per-class precision, recall, F1 and a confusion matrix, excluding and counting `NOT_ASSESSABLE`. Evaluate the separate technical-contradiction label only with a model or rule designed for that distinct target; reference NLI contradiction is an imperfect proxy. For concept extraction, compare predicted concept IDs against supported/missing/contradicted labels, with per-concept and aggregate precision/recall; document whether the method can actually map to expert IDs. Do not count unlabeled records as negatives. Calibration, threshold choice and any prompt revisions must use a development set, with a fresh held-out set kept separate. Report confidence intervals clustered by question if data permit; this 36-answer pilot is primarily for testing the protocol, not significance or publication claims.

### Run validation and NLI evaluation

In Command Prompt, from `research\iaem`:

```cmd
.venv\Scripts\python.exe evaluate_expert_annotations.py validate
.venv\Scripts\python.exe evaluate_expert_annotations.py evaluate --local-files-only --output data\mohler\expert_pilot_v1\coordinator_private\evaluation_01.json
.venv\Scripts\python.exe -m unittest -v test_expert_annotations test_mohler_concept_nli test_mohler test_baseline
```

Validation permits unreviewed rows so a six-answer pilot can be completed first. It reports completed counts, agreement on overlapping assessable reviews, class matrices, Cohen's kappa where defined, and SHA-256 checksums of input files. Zero completed records produces null agreement, not a passing research result. Each input file must retain all pilot answer IDs and unchanged source text; completed rows need distinct reviewer IDs, rationale, exact rubric version and valid labels.

In `concept_consensus_template.csv`, create **one row per concept** for each reviewed question (repeat `question_id` for multiple concepts). Set `review_status` to `ADJUDICATED`, `reference_suitability` to `SUITABLE`, the `adjudicator_id`, `rubric_version` to `concept-nli-v0.1-draft`, and supply a unique concept ID and definition. For an unsuitable question, use `reference_suitability=NOT_ASSESSABLE`, `review_status=ADJUDICATED` and the same required identity/version; do not add approved concepts. Completed answer reviews must classify every approved concept exactly once unless either dimension is not assessable. Use semicolons between concept IDs and record a reason when using `NOT_ASSESSABLE`. A contradiction span must occur in the original answer. Completed adjudication rows also require `review_status=ADJUDICATED` and two completed independent reviewer rows. Leave untouched rows `UNREVIEWED` with blank labels.

`evaluate` requires at least one assessable adjudicated whole-reference label; it runs the pinned NLI model in CPU mode with fixed argmax (neutral maps to `INSUFFICIENT`), prints a confusion matrix and per-class metrics, and can write a new JSON report without overwriting. It evaluates only completed assessable adjudications. It does not evaluate the separate technical-contradiction or concept labels. Undefined metrics are null. With small counts, do not interpret kappa or F1 as conclusive. The source is a previously selected validation pilot, not a final held-out test. The validator checks the source archive hash and source text, but cannot determine expert qualifications, truly independent review, or semantic correctness.

## Handling and CSV safety

CSV source text beginning with `=`, `+`, `-`, or `@` is prefixed with an apostrophe to prevent spreadsheet formula execution. The prefix is an export safeguard, not part of the answer. Treat the workbook and annotations as restricted research data. The coordinator retains the source archive and manifest locally under ignored `data/`; share only under the source's applicable terms. No names or contact information should be entered. Record version, date, and reviewer role outside student-answer text.
