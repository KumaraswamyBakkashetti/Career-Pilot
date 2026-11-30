# CareerPilot research blueprint

Status: research design draft, 30 November 2026. No model has been trained or evaluated under this protocol. All numerical examples and proposed sample sizes are planning assumptions, not findings. The scope and feasibility must be reviewed by the four-person team and research supervisor before data collection.

## 1. Problem and boundaries

CareerPilot aims to help a student choose useful next skills, practise technical interviews, and update recommendations as evidence accumulates. This research asks whether a graph-informed ranking model and a multidimensional answer evaluator improve on simpler methods using independently collected human judgments. The product is a learning aid, not a hiring or admissions decision system.

The existing Phase 3 stores resume mentions as extracted, confirmed, or rejected evidence; confirmation is not a proficiency measurement. The existing role graph supplies sourced requirements but does not currently establish validated prerequisite edges or numerical role importance. Keep that distinction: represent an unassessed skill as **unknown**, not zero proficiency. Do not convert a confirmed resume mention into a quantitative proficiency score. The examples in the handoff are hypothetical.

## 2. Initial literature review and novelty audit

This is a targeted first pass, not a systematic review or a claim of novelty. Record search date, sources, queries, inclusion criteria, exclusions, full-text review, and backward/forward citations before finalizing a paper claim.

| Work | Verified relevance | Difference and open question for CareerPilot |
| --- | --- | --- |
| [JobXMLC (2023)](https://aclanthology.org/2023.findings-eacl.163/) | Uses graph neural networks to predict job skills from job descriptions. | Job-skill prediction is not the same target as ranking a student's next learning action after assessment; compare task, data, and graph assumptions. |
| [Combined representation learning for job and skill recommendation (2018)](https://doi.org/10.1145/3269206.3272023) | Combines job transitions, job-skill links, and skill co-occurrence for recommendation. | Strong prior for combining structures; evaluate whether CareerPilot's longitudinal assessment evidence adds value. |
| [SemEval-2013 Task 7](https://aclanthology.org/S13-2045/) | Established student response analysis benchmark. | Useful answer-scoring baseline; its labels and educational domains are not equivalent to five technical interview dimensions. |
| [Alice: rubric-based multidimensional short-answer scoring (2026)](https://aclanthology.org/2026.emnlp-main.667/) | Studies rubric-conditioned, multidimensional scoring on German educational data. | Closely related to IAEM; investigate transfer to technical English, unseen questions, and human annotation before claiming novelty. |
| [Deep Knowledge Tracing (2015)](https://arxiv.org/abs/1506.05908) | Models student knowledge over learning interactions. | Shows adaptive student-state modeling predates this project; career-skill evidence may be much sparser and less standardized. |
| [Whisper (2022)](https://arxiv.org/abs/2212.04356) | Pretrained multilingual speech recognition provides an ASR baseline. | Technical terms, accents and downstream evaluation errors require measurement on the team's own consented data. |

Search next: ACL Anthology, ACM Digital Library, IEEE Xplore, arXiv and Google Scholar for graph-based skill sequencing, prerequisite-aware learning-to-rank, technical interview scoring, rubric-conditioned grading, and error propagation from ASR. A reviewer should independently examine the closest papers' tasks, datasets, splits, models, and evaluation. The proposed contribution is an **untested hypothesis**: a controlled study of interview-derived evidence as an incremental input to personalized skill ranking. A combination of familiar technologies alone is not novelty.

## 3. Research questions and preregistered hypotheses

- **RQ1:** Does graph structure improve expert-ranked next-skill recommendations beyond strong non-graph baselines? H1: the graph model has higher held-out NDCG@5 than the best feature-based model. A null or negative result is publishable evidence if the study is sound.
- **RQ2:** How closely does IAEM agree with human rubric ratings compared with concept coverage, semantic similarity, feature-based ML, and a reproducible LLM baseline? H2: the multitask model improves held-out per-dimension MAE; superiority is not assumed.
- **RQ3:** Does interview-derived evidence change rankings in a way experts prefer compared with an identical static-profile input? H3: blinded experts prefer the updated-evidence ranking in paired comparisons. This tests recommendation agreement, not real learning outcomes.
- **RQ4, optional:** How do ASR errors affect technical-term recognition and downstream scoring compared with human transcripts? H4: error effects are measurable and vary by recording condition; direction and magnitude are unknown.

Fix primary endpoint, comparison, dataset version, split, metric, statistical method, and analysis code before opening the final test set. Limit the primary claim to the task actually measured. Expert ranking agreement is not proof of improved learning or employment.

## 4. ASPM task and data contracts

Input at time t: opaque student pseudonym, canonical role and graph dataset version, candidate skills, observed evidence summaries and timestamps, assessment observations, and an explicit missingness mask. Evidence includes source type, provenance, verification, measurement uncertainty and recency; student data stays in MongoDB. Canonical roles and skills stay in Neo4j. Output: a ranked list of canonical skill IDs, model/rule version, feature snapshot hash, explanation factors, and uncertainty or abstention. A ranking score is an ordering signal, not a calibrated probability of competence.

Collect independently annotated **student-state / role / candidate-set** cases. Each case needs a time cutoff, evidence available before that cutoff, curated candidate IDs, and at least two independent qualified raters. Raters assign relevance tiers or pairwise preferences plus uncertainty; capture rationale and ties. A third rater adjudicates disagreements for an agreed reference while retaining all raw annotations. Randomize presentation order and blind raters to model outputs. Freeze the policy for insufficient evidence and prerequisite uncertainty. Role importance is a sourced category until an expert-reviewed numeric mapping is explicitly validated.

Public source candidates: [ESCO](https://esco.ec.europa.eu/en/use-esco/download) and [O*NET](https://www.onetcenter.org/database.html) provide occupation/skill data, not student-specific priority labels. Audit versions, licenses, geography, mappings, and provenance before importing. Neither alone is ground truth for RQ1. Synthetic profiles may exercise code and support controlled experiments, but must be tagged, isolated from the human test set, and never used to claim real-world improvement. Provisional feasibility pilot: 30–50 cases, two raters each; determine full sample size and uncertainty from pilot variability and available recruitment, not from an arbitrary target.

Baselines: random and role-importance-only; transparent gap/importance rule using assessed outcomes and a separate unknown category; semantic evidence similarity; linear pairwise ranker; XGBoost/LightGBM ranking if data volume supports it; graph-only; feature model without graph. Report performance on identical candidates and inputs. Avoid deriving priority ground truth from the same rule used by a baseline.

Candidate research model: node features from canonical skill text and verified graph relationships; role and student evidence features fused with skill embeddings; GraphSAGE or GAT only after a graph-size/edge-quality audit. For expert preference i > j, pairwise loss may be `log(1 + exp(-(s_i - s_j)))`, with ties omitted or modeled explicitly. Tune on validation cases only; rank within each case. Graph ablations require genuinely reviewed edges; the current small seed graph is insufficient evidence that a GNN will train reliably. If data or graph is insufficient, report the rule/linear baseline and defer the GNN.

## 5. IAEM task, rubric, and data

Input: question ID/text, candidate's answer or confirmed transcript, versioned rubric, expected concepts and their source, and target canonical skill IDs. Output: five dimension ratings with rubric version, optional evidence spans and uncertainty, plus abstention for unsupported or low-confidence inputs. Scores are assessment outputs, not independently validated skill proficiency. Keep candidate-visible feedback editable and reviewable.

Pilot an ordinal 1–5 rubric, with **not assessable** available separately:

| Dimension | 1 anchor | 3 anchor | 5 anchor |
| --- | --- | --- | --- |
| Correctness | Major technical claims are wrong | Core claim correct with a substantive error or uncertainty | Relevant technical claims correct; no material error |
| Completeness | Almost none of required concepts | Some major concepts, important omissions | All essential concepts addressed |
| Depth | Definition only or unsupported | Some mechanism/reasoning | Explains mechanisms and meaningful trade-offs |
| Relevance | Does not address question | Partially addresses it | Directly addresses all parts |
| Clarity | Meaning cannot be followed | Understandable with some ambiguity | Clear, logically organized, understandable |

These are draft anchors; create question-specific exemplars, distinguish incorrect from missing, allow equivalent valid concepts, and calibrate raters on a pilot before locking rubric v1. Overall score is optional; do not assume dimensions have equal weights. Double-rate all evaluation answers where feasible; report ordinal weighted kappa or ordinal Krippendorff alpha and per-dimension agreement with confidence intervals. Keep rater identities pseudonymous and retain raw scores before adjudication.

Gather consented responses across several skills, questions, quality levels, and speakers. Annotators should not see names, model output, or speech accent when grading text. Prompt variants, generated responses, and near duplicates must remain in the same split group as their originating question/answer. Public SemEval data provides an external baseline, not labels for CareerPilot's five dimensions; audit access, license, domain, label compatibility and permitted use first. Pilot 20–30 questions and 5–10 answers per question as a feasibility target, not a statistical guarantee. Estimate label distributions and rater burden before scaling.

Baselines: majority/median by training data, concept coverage with negation/error limitations, answer-reference embedding similarity, a feature model including concept coverage and length, and a pinned LLM with fixed prompt/schema and repeated runs. Train a cross-encoder with rubric/question/answer and separate ordinal heads only if the labels support it. Compare an independent-head model with shared-encoder multitask learning; tune truncation and weights using validation data. Report each dimension; a correct but short answer should not automatically receive a poor correctness score.

## 6. Speech-to-text

Benchmark pretrained Whisper/faster-whisper variants on the same consented technical audio, with model revision, decoding settings, device, concurrency, and audio preprocessing recorded. First build human reference transcripts and a versioned glossary; independently review uncertain words. Measure WER `(S + D + I) / N`, CER, technical-term recall and precision after a predeclared normalization policy, real-time factor, peak memory, and latency. Include a human transcript condition and compare IAEM outputs on paired human versus ASR transcripts. Inspect omissions, inserted speech, accents, background noise, short answers, and technical names. Let students edit and confirm transcripts before scoring. Fine-tune only if measured errors justify it and rights, data volume, and compute permit.

## 7. Splits, metrics, and statistical analysis

ASPM: split by student identity, not individual snapshots; maintain time ordering for longitudinal testing. Reserve role/candidate-family holdouts where coverage permits. IAEM: report both unseen answers to known questions and a harder unseen-question split; group paraphrases and near-duplicates by question and prevent student overlap in the primary test. If enough data exists, add a held-out skill-domain test. ASR: split by speaker, and report conditions without using recordings from one speaker on both sides of a tuning/test boundary. Use grouped cross-validation for limited data; keep a locked independent test set.

Primary ASPM metric: NDCG@5 on independently annotated candidate relevance; report P@5 and rank stability, defining handling for ties, variable candidate sets, and cases with no relevant items in advance. MRR is suitable only if a defensible single best item is defined. Report per-role and cold-start results with case counts. Primary IAEM metric: per-dimension MAE on ordinal scores; report quadratic weighted kappa, Spearman correlation, per-class errors and calibration/abstention where meaningful. Correlations can be unstable with few or constant labels. RQ3 uses paired blinded preference and confidence intervals; ASR uses WER/CER and paired downstream score differences. Resample **students** (and preserve question/speaker clusters), use paired bootstrap confidence intervals, and predeclare multiplicity correction for secondary comparisons. Do not report significance for tiny subgroups as proof of fairness.

## 8. Ablations, robustness, and error analysis

For ASPM compare full features against removal of graph, semantic evidence, assessed performance, history, and role information one at a time with the same splits and tuning budget. Test missing evidence, cold-start students, conflicting sources, sparse graph neighborhoods, and time shifts. Graph edge removal must not destroy the definition of the task.

For IAEM compare concept features, rubric, question, answer and multitask heads with controlled ablations; test concise correct vs verbose wrong answers, negation, paraphrases, alternative valid answers, and unseen questions. Audit potential answer-length and language-style bias. For ASR inspect domain terminology and hallucinated or missing text. Log representative error categories and adjudication; never publish private answers/audio without explicit permission.

## 9. Safe integration and state update

```text
Authenticated student → private interview session → audio → ASR draft
  → student-reviewed transcript → IAEM assessment candidate → reviewed evidence
  → versioned student evidence snapshot → ASPM ranking → explainable recommendations
```

Add versioned interview sessions, questions/rubrics, transcripts, assessments and evidence events in MongoDB, tied to the authenticated owner. Neo4j remains canonical knowledge; inference cannot create canonical skills or overwrite graph assertions. Model artifacts must carry dataset, split, code, model, rubric, preprocessing and calibration versions. Introduce provider interfaces and a model registry; serve only explicitly evaluated, compatible versions. Research endpoints should use authenticated identity, never trust a submitted student ID. Add timeouts, input bounds, audit metadata and abstention; preserve a deterministic fallback.

Initial state update: retain each question-level assessment with timestamp, skill mapping, rubric and uncertainty. Display a descriptive evidence history until repeated assessment data supports a validated aggregation model. Do not average dimensions into a proficiency probability or automatically overwrite confirmed student evidence. Separate offline research from student-facing release; obtain informed consent and supervisor/institutional review as applicable, define retention/deletion, restricted access, and a withdrawal process.

## 10. Reproducibility and governance

Version data manifests and split IDs, preserve provenance and consent restrictions, fix random seeds and library/model revisions, log hardware and evaluation commands, and maintain a leakage checklist. Store restricted data outside Git; publish only approved de-identified artifacts. Track experiment ID, configuration, results and failed runs. Treat model weights, licenses, external-provider retention policies, and costs as explicit decisions. Benchmark offline; do not collect or transmit personal resumes/audio to external services without an approved data policy.

## 11. Team and provisional timeline

| Weeks | Member 1: ranking | Member 2: answer scoring | Member 3: speech | Member 4: data/integration |
| --- | --- | --- | --- | --- |
| 1–2 | Literature, graph audit, candidate task | Literature, rubric draft | ASR literature and hardware audit | Consent, source/license audit, study plan |
| 3–4 | Expert-case pilot, rules | Calibrate raters, answer pilot | Consented audio/transcript pilot | Annotation tooling, splits, agreement |
| 5–7 | Baselines and grouped evaluation | Baselines and held-out questions | CPU/GPU benchmark | Versioned datasets, reproducibility |
| 8–10 | Train graph model if viable | Train multitask model if viable | ASR downstream error study | Integration contracts, leakage review |
| 11–12 | Ablations and errors | Agreement, errors and robustness | Analysis and limitations | Synthesis, paper draft and audit |

Timeline assumes part-time availability and access to qualified raters; it is a planning hypothesis. All members jointly review study design and writing. No research participant recruitment should begin before applicable approval and consent processes.

## 12. Decision gates and immediate next steps

1. Review the six cited papers plus nearest related work and document task-level differences; avoid claiming novelty until that audit is complete.
2. Confirm supervisor, consent requirements, rater availability, compute budget, and a realistic collection schedule.
3. Audit the existing Neo4j graph and evidence schema; define reviewed prerequisite data and unknown-state semantics.
4. Pilot the two annotation protocols, compute agreement, revise anchors, and estimate effort/sample requirements.
5. Freeze independent grouped splits and evaluation scripts; implement transparent baselines before neural models.
6. Decide whether enough labels and graph structure exist for a GNN and multitask encoder; otherwise publish the baseline/feasibility study honestly.
7. Evaluate the feedback loop offline first; only a separately designed longitudinal study can support a claim that it improves learning outcomes.

Open decisions: final research claim and target venue, datasets/licenses, annotation budget, sample size, graph source, objective, encoder, calibration, proficiency aggregation, ASR adaptation, and deployment policy. None has been silently finalized by this blueprint.
