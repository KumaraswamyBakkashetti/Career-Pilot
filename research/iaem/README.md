# Interview answer evaluation: research starter

This is an offline research prototype for correctness and completeness. It does not assess real students or update CareerPilot profiles. The question bank and rubric are **drafts requiring technical and rater review**. The synthetic examples are for checking the pipeline only; their illustrative labels are not human judgments or evidence of model quality.

## Files

- `questions.json`: 20 draft questions with reference answers and alternative terms for each expected concept.
- `rubric.md`: 1–5 anchors and annotation instructions.
- `data/answers.synthetic.jsonl`: fictional example answers and illustrative labels.
- `data/annotation-template.csv`: one blank annotation per rater and answer; never put identifiable student information in Git.
- `baseline.py`: validation, concept coverage, TF-IDF cosine similarity, a training-set median baseline, and MAE. TF-IDF and concept coverage are **signals**, not correctness ratings. A prediction for completeness is only produced after fitting a simple linear calibration on an explicitly designated training split. No baseline predicts correctness from concept coverage.
- `test_baseline.py`: regression tests for validation, leakage checks and baseline behavior.
- `minilm_baseline.py`: optional pretrained MiniLM semantic similarity with train-only completeness calibration and test MAE.

## Run the synthetic smoke test

From the repository root, using Python 3.12+:

```cmd
cd research\iaem
python baseline.py validate --questions questions.json --answers data\answers.synthetic.jsonl
python baseline.py evaluate --questions questions.json --answers data\answers.synthetic.jsonl --allow-synthetic
python -m unittest -v test_baseline
```

The smoke-test split deliberately contains just two train and two test questions, with separate fictional students. Its MAE demonstrates arithmetic only and must not be reported as research performance. No weights are downloaded, no network call is made, and no external package is required.

## Annotation workflow

1. Two qualified reviewers audit each question, concept list, and reference answer; record their approval and any sources externally before using it.
2. Collect written answers under the approved consent and retention policy. Assign random `answer_id` and `student_id` pseudonyms. Store the participant-to-pseudonym mapping separately with restricted access.
3. Give two raters independent copies of the annotation template. Do not show the reference scores, model predictions, participant names, or other rater's ratings. Use `NA` for not assessable and retain raw annotations.
4. Resolve disagreements through documented adjudication. Export one adjudicated label per answer, keeping original ratings separately; never overwrite them. Specify `label_source` as `human_adjudicated` only after this process.
5. Assign `train`, `validation`, or `test` at the question and student level. This starter rejects overlap across splits. Maintain grouping for paraphrased questions and near duplicates manually; validation cannot infer all such relationships.
6. Run evaluation without `--allow-synthetic`. Only human-adjudicated records are accepted. Do not tune on the test set; repeat experiments using a frozen split and record versions.

The JSONL contract is documented by the synthetic records. `correctness` and `completeness` are integers 1–5 or null when not assessable. Every answer must have a known question, nonempty pseudonymous IDs, `origin`, `label_source`, and split. The tool reports dimensions independently, excludes null labels, and never creates an overall score.

## Interpretation and next models

Coverage checks literal concept aliases; it can reward an incorrect or negated statement. TF-IDF similarity measures lexical overlap, not semantic equivalence or factual correctness. Both can miss valid alternative wording. Calibrated scores are clipped to 1–5 and depend on training labels; inspect raw signals and errors. The median baseline uses training labels only. All examples in the bundled smoke test are synthetic.

## MiniLM semantic baseline

In Windows Command Prompt, from this directory, create an isolated environment and install the optional research dependency (the download includes PyTorch and may be large):

```cmd
python -m venv .venv
.venv\Scripts\python.exe -m pip install -r requirements-minilm.txt
.venv\Scripts\python.exe minilm_baseline.py --questions questions.json --answers data\answers.synthetic.jsonl --allow-synthetic
```

The first model run downloads `sentence-transformers/all-MiniLM-L6-v2` from Hugging Face into the standard Hugging Face cache. Model revision `c9745ed1d9f207416be6d2e6f8de32d1f16199bf` and the top-level Sentence Transformers version are pinned; transitive dependencies are not locked, so record the actual environment with `.venv\Scripts\python.exe -m pip freeze` for reproducibility. After downloading, add `--local-files-only` to run without network access. If a proxy or firewall blocks downloads, configure access or prepopulate the cache on an approved machine.

For human-rated data, substitute your access-controlled JSONL file path and omit `--allow-synthetic`. The tool validates question and student disjointness, fits its linear completeness calibration **only on labeled training answers**, and reports test cosine similarity and completeness MAE. Null completeness labels are excluded. It does not use validation labels or predict correctness. If no training completeness labels exist, calibration and MAE are null.

MiniLM compares each answer with that question's reference answer using cosine similarity. Similar wording can still contain a false claim or negation, so scores are not correctness or proficiency. This English sentence encoder truncates long text at its model sequence limit; the run reports that limit. The synthetic smoke-test metrics are not research results. Use separately reviewed reference answers and a frozen unseen-question/student test split for real evaluation.

A pretrained DeBERTa-based multitask model is a later experiment, contingent on enough labeled data and measured reviewer agreement. Keep model artifacts and sensitive data out of Git, and consult the root research blueprint for the full evaluation design.

## Mohler computer-science benchmark

The original archive is from [Mohler et al. (2011), ACL Anthology](https://aclanthology.org/P11-1076/). `data/mohler/original.zip` and generated data are ignored by Git. Check the archive's README and obtain clarification of reuse, redistribution, and publication rights as necessary; its README supplies a citation but does not specify a license. The source contains student responses and averaged human **correctness grades from 0 to 5**; these are not CareerPilot completeness scores or adjudicated IAEM rubric labels.

```cmd
.venv\Scripts\python.exe mohler_benchmark.py --local-files-only --output-dir data\mohler\my_run
```

The script reads the archive without extracting it, excludes questions marked with `#` in the source, strips HTML line breaks, checks counts and scores, preserves the original 0–5 scale, and outputs a separate JSONL schema plus `results.json`. It allocates assignments 1–7 to training, 8 to validation, 9–12 to test; later-split exact duplicate question and answer texts are discarded. Training alone fits linear calibrations and TF-IDF vocabulary/IDF. The held-out test compares a training median, MiniLM cosine, TF-IDF cosine, reference-term overlap, log answer length, and a fixed-alpha ridge regression combining all four signals. Each calibrated signal and the ridge prediction is clipped to 0–5. Ridge **includes MiniLM**; it is not a model-free or independent comparison. Validation is unused and no model selection is performed. The report includes answer-level MAE/RMSE, question-macro MAE and predictions keyed by source answer ID. It does not overwrite an existing prepared dataset.

Reference-term overlap is the fraction of unique reference tokens also present in the answer, not an expert concept-coverage score. TF-IDF and term overlap can reward incorrect statements that repeat reference words. Answer length is a deliberately weak bias-detection baseline, not a grading recommendation. No method independently checks factual correctness; these results must not be used to grade students.

**Limitations:** the source removes real student identifiers, so student-level independence is unknown and IDs are null. Exact text deduplication does not detect paraphrases, repeated participants or other leakage. The split is a single exploratory split, chosen for this starter, not the paper's published protocol. Answers may be truncated by MiniLM. Human scores and source wording are not verified for CareerPilot's target population. Do not treat these results as evidence of interview performance or label the outputs as proficiency; assess source terms before sharing or using in a publication.

### Content-word and NLI experiment

```cmd
.venv\Scripts\python.exe mohler_concept_nli.py --output data\mohler\concept_nli_next.json --local-files-only
.venv\Scripts\python.exe -m unittest -v test_mohler_concept_nli test_mohler test_baseline
```

The first NLI run requires internet access and should omit `--local-files-only`. It downloads the pinned `cross-encoder/nli-deberta-v3-small` revision `fa2804872c3b4bd748f38c0185cc85775361e735` from Hugging Face. The model was pretrained on SNLI/MultiNLI; its outputs are not automatically valid for technical interviews. Answer is the NLI premise and reference answer is the hypothesis. The script validates the model label order, applies softmax to logits, and uses contradiction and entailment signals for training-only score calibration and fixed-alpha ridge models. `content_nli` combines lexical content-word coverage and NLI; `content_nli_minilm` additionally uses MiniLM. A separate MiniLM baseline is recomputed on exactly the same test records.

The content-word proxy removes English stop words and measures exact reference-token overlap. It is **not** an expert-annotated concept model: it misses synonyms, does not recognize negation, and can overcount irrelevant words. The NLI output is likewise a model score, not a verified contradiction label. Mohler provides no ground-truth contradiction labels, so this experiment measures correctness MAE rather than contradiction precision/recall. Scores are exploratory: this test set was already inspected during baseline work. Prepare a new held-out set with independently labeled contradictions and expert concept rubrics before drawing claims.

## Local scoring smoke test

`score_smoke.py` sends 11 fictional answers to a local Ollama model. It checks illustrative score ranges and whether quoted evidence appears in the answer. Start Ollama and install a model first, then run:

```powershell
python research/iaem/score_smoke.py qwen2.5:3b
```

The prompts in this diagnostic are experimental and are not the production scoring implementation. The cases and expected ranges have not been independently rated. Passing a range check does not verify feedback correctness, generalization, fairness, or reliability. Review the suggested feedback separately and evaluate on independently rated, held-out interviews before enabling scores. Audio, real names and user interviews are not included in this smoke test. Model output can vary between runs.
