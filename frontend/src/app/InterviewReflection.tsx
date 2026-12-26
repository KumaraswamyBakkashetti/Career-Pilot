import { useEffect, useRef, useState } from "react";
import { ApiError } from "../api/client";
import {
  evaluateInterview,
  getStructuredFeedback,
  type InterviewFeedback,
  type StructuredFeedback,
  type StructuredStage,
} from "../api/interview";
import { PracticePlan } from "./PracticePlan";
import { ReferenceFeedback } from "./ReferenceFeedback";
import { ConfirmDialog } from "./ui/ConfirmDialog";
import { CheckCircleIcon, CloseIcon } from "./ui/Icons";
import "./interview-studio.css";
import "./interview-results.css";

export type ReflectionTurn = {
  question: string;
  answer: string;
  label?: string;
  stage?: StructuredStage;
};

/** The server's mark for questions the local model cannot judge reliably. */
const NOT_SCORED = "Not scored";

/** Identifies the exact words that were scored, to notice when they change. */
const wording = (turns: ReflectionTurn[]) =>
  JSON.stringify(turns.map((turn) => turn.answer));

function scoringError(failure: unknown): string {
  const code = failure instanceof ApiError ? failure.code : "";
  if (code === "INTERVIEW_LLM_UNAVAILABLE")
    return "The local language model is unavailable. Start Ollama and try again.";
  if (code === "INTERVIEW_UNAVAILABLE")
    return "The local comparison model is unavailable. Check the interview setup and try again.";
  return "Your answers could not be scored. Please try again.";
}

function tier(score: number | null): string {
  if (score === null) return "none";
  return score >= 7 ? "high" : score >= 5 ? "mid" : "low";
}

function Scores({ feedback }: { feedback: StructuredFeedback }) {
  const { readiness, categories } = feedback;
  return (
    <>
      {readiness && (
        <div className="ir-overall">
          <p
            className={`ir-total ir-${tier(readiness.overall_score)}`}
            aria-label={
              readiness.overall_score === null
                ? "No overall score"
                : `Overall score ${readiness.overall_score.toFixed(1)} out of 10`
            }
          >
            <strong>{readiness.overall_score?.toFixed(1) ?? "–"}</strong>
            <span>/ 10</span>
          </p>
          <div>
            <h2>{readiness.level}</h2>
            <p>{readiness.summary}</p>
            {readiness.focus_areas.length > 0 && (
              <p className="ir-meta">
                Work on first: {readiness.focus_areas.slice(0, 2).join(", ")}
              </p>
            )}
          </div>
        </div>
      )}
      <div className="ir-rounds">
        {categories.map((item) => (
          <article key={item.key} className={`ir-${tier(item.score)}`}>
            <header>
              <h3>{item.label}</h3>
              <strong>
                {item.score === null ? "Not scored" : `${item.score} / 10`}
              </strong>
            </header>
            <div className="ir-bar" aria-hidden="true">
              <span style={{ width: `${(item.score ?? 0) * 10}%` }} />
            </div>
            {!!item.checks?.length && (
              <ul className="ir-checks">
                {item.checks.map((check) => (
                  <li key={check.label} className={check.met ? "met" : ""}>
                    {check.met ? <CheckCircleIcon size={16} /> : <i />}
                    {check.label}
                    <span>{check.met ? "Found" : "Not found"}</span>
                  </li>
                ))}
              </ul>
            )}
            {item.evidence && <blockquote>“{item.evidence}”</blockquote>}
            <p>
              <b>
                {item.basis === NOT_SCORED ? "Check yourself:" : "Next time:"}
              </b>{" "}
              {item.recommendation}
            </p>
          </article>
        ))}
      </div>
    </>
  );
}

export function InterviewReflection({
  token,
  initialTurns,
  onBack,
  onClose,
  backLabel = "Back to interview",
  roleName = "",
  notice = "",
  sessionId = "",
  savedFeedback = null,
  autoScore = false,
  onSave,
  onPractise,
  practice,
}: {
  token: string;
  initialTurns: ReflectionTurn[];
  onBack: (turns: ReflectionTurn[]) => void;
  onClose?: () => void;
  backLabel?: string;
  roleName?: string;
  notice?: string;
  sessionId?: string;
  savedFeedback?: StructuredFeedback | null;
  autoScore?: boolean;
  /** Saves corrected answers. Without it, corrections last only for this session. */
  onSave?: (turns: ReflectionTurn[]) => Promise<void>;
  /** Shows what this interview changed in the practice plan, and starts the next one. */
  onPractise?: (skillId: string) => void;
  /** Single-question practice compares the opening answer with a reference instead. */
  practice?: { questionId: string; openingQuestion: string };
}) {
  const [turns, setTurns] = useState(initialTurns);
  const [saved, setSaved] = useState(initialTurns);
  const [editing, setEditing] = useState<number | null>(null);
  const [scores, setScores] = useState(savedFeedback);
  const [comparison, setComparison] = useState<InterviewFeedback | null>(null);
  const [scoredWording, setScoredWording] = useState(() =>
    wording(initialTurns),
  );
  const [busy, setBusy] = useState<"" | "saving" | "scoring">(
    autoScore && initialTurns.length > 0 ? "scoring" : "",
  );
  const [error, setError] = useState("");
  const [status, setStatus] = useState("");
  const [leaving, setLeaving] = useState<(() => void) | null>(null);
  const request = useRef<AbortController | null>(null);

  const scorable = practice
    ? turns.filter((turn) => turn.question === practice.openingQuestion)
    : turns;
  const hasScores = scores !== null || comparison !== null;
  const outdated = hasScores && wording(scorable) !== scoredWording;
  const unsaved = !!onSave && wording(turns) !== wording(saved);
  // Unchanged answers keep their scores, so scoring again only helps rounds without a checklist.
  const incomplete = !!scores?.categories.some(
    (item) =>
      item.basis !== NOT_SCORED &&
      !item.checks?.length &&
      turns.some((turn) => turn.stage?.startsWith(item.key)),
  );
  const canImprove = !hasScores || outdated || incomplete;
  const blank = turns.some((turn) => !turn.answer.trim());

  useEffect(() => {
    if (!unsaved) return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [unsaved]);

  function requestScores(): Promise<void> {
    const current = new AbortController();
    request.current?.abort();
    request.current = current;
    const result = practice
      ? evaluateInterview(token, practice.questionId, scorable[0]!.answer).then(
          (value) => () => setComparison(value),
        )
      : getStructuredFeedback(token, sessionId, hasScores, current.signal).then(
          (value) => () => setScores(value),
        );
    return result.then(
      (show) => {
        if (current.signal.aborted) return;
        show();
        setScoredWording(wording(scorable));
        setBusy("");
      },
      (failure: unknown) => {
        if (current.signal.aborted) return;
        setError(scoringError(failure));
        setBusy("");
      },
    );
  }

  useEffect(() => {
    if (autoScore && initialTurns.length) void requestScores();
    return () => request.current?.abort();
    // Runs once per opened interview; later corrections are scored on request.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function save(): Promise<boolean> {
    if (!onSave || !unsaved) return true;
    setBusy("saving");
    setError("");
    setStatus("");
    try {
      await onSave(turns);
      setSaved(turns);
      setEditing(null);
      setStatus("Corrections saved.");
      return true;
    } catch {
      setError("Your corrections could not be saved. Please try again.");
      return false;
    } finally {
      setBusy("");
    }
  }

  async function score() {
    // The server scores its saved copy, so corrections must reach it first.
    if (!(await save())) return;
    setEditing(null);
    setError("");
    setBusy("scoring");
    await requestScores();
  }

  function leave(action: () => void) {
    if (unsaved) setLeaving(() => action);
    else action();
  }

  const canScore = !busy && !blank && scorable.length > 0;

  return (
    <section
      className="voice-studio structured-interview"
      aria-labelledby="results-title"
    >
      <div className="iv-page">
        <header className="iv-header">
          <div>
            <strong>{roleName || "Question practice"}</strong>
            <span>
              {turns.length} {turns.length === 1 ? "answer" : "answers"}
            </span>
          </div>
          <button
            type="button"
            className="iv-secondary iv-end"
            onClick={() => leave(() => onBack(turns))}
          >
            {backLabel}
          </button>
          {onClose && (
            <button
              type="button"
              className="iv-icon-button"
              onClick={() => leave(onClose)}
              aria-label="Close results"
            >
              <CloseIcon size={20} />
            </button>
          )}
        </header>
        <div className="iv-setup ir-page">
          <h1 id="results-title">Your results</h1>
          {notice && (
            <p className="ir-notice" role="alert">
              {notice}
            </p>
          )}
          <section
            className="iv-card ir-summary"
            aria-label={practice ? "Reference comparison" : "Scores"}
            aria-busy={busy === "scoring"}
          >
            {scores && <Scores feedback={scores} />}
            {comparison && <ReferenceFeedback feedback={comparison} />}
            {outdated && busy !== "scoring" && (
              <p className="ir-notice" role="status">
                You changed your answers, so this result describes the earlier
                wording.
              </p>
            )}
            {busy === "scoring" ? (
              <p className="ir-working" role="status">
                <i />
                {practice
                  ? "Comparing your answer…"
                  : "Checking your answers. This usually takes 10 to 30 seconds."}
              </p>
            ) : (
              !hasScores && (
                <div className="ir-empty">
                  <h2>
                    {scorable.length
                      ? practice
                        ? "Not compared yet"
                        : "Not scored yet"
                      : "No answers to score yet"}
                  </h2>
                  <p>
                    {scorable.length
                      ? `Read your answers below and correct anything the microphone misheard. Then ${practice ? "compare the first one with a reference" : "score them"}.`
                      : "Finish at least one answer and it will appear here."}
                  </p>
                </div>
              )
            )}
            {error && <p role="alert">{error}</p>}
            {!busy && scorable.length > 0 && canImprove && (
              <button
                type="button"
                className="iv-primary"
                disabled={!canScore}
                onClick={() => void score()}
              >
                {unsaved
                  ? "Save and score"
                  : hasScores
                    ? "Score again"
                    : practice
                      ? "Compare my opening answer"
                      : "Score my answers"}
              </button>
            )}
            <small>
              {practice
                ? "Word similarity is a prompt for reflection. It does not say whether an answer is correct."
                : "This is a practice estimate. A small language model looks for each point in your transcript, and it can be wrong. It is not a hiring decision."}
            </small>
          </section>
          {scores && onPractise && !busy && !outdated && (
            <PracticePlan
              key={scoredWording}
              token={token}
              sessionId={sessionId}
              onPractise={onPractise}
            />
          )}
          {turns.length > 0 && (
            <section className="ir-answers" aria-labelledby="answers-title">
              <h2 id="answers-title">Your answers</h2>
              {turns.map((turn, index) => {
                const label = turn.label ?? `Question ${index + 1}`;
                return (
                  <article key={index} className="iv-card">
                    <header>
                      <span>{label}</span>
                      <button
                        type="button"
                        className="iv-quiet"
                        disabled={busy !== ""}
                        aria-expanded={editing === index}
                        aria-label={
                          editing === index
                            ? `Done correcting: ${label}`
                            : `Correct answer: ${label}`
                        }
                        onClick={() =>
                          setEditing(editing === index ? null : index)
                        }
                      >
                        {editing === index ? "Done" : "Correct"}
                      </button>
                    </header>
                    <h3>{turn.question}</h3>
                    {editing === index ? (
                      <textarea
                        aria-label={`Your answer: ${label}`}
                        autoFocus
                        rows={Math.min(
                          14,
                          Math.max(4, Math.ceil(turn.answer.length / 80) + 1),
                        )}
                        maxLength={practice ? 20000 : 4000}
                        disabled={busy !== ""}
                        value={turn.answer}
                        onChange={(event) => {
                          const answer = event.target.value;
                          setStatus("");
                          setTurns((values) =>
                            values.map((value, at) =>
                              at === index ? { ...value, answer } : value,
                            ),
                          );
                        }}
                      />
                    ) : (
                      <p>{turn.answer}</p>
                    )}
                  </article>
                );
              })}
              <p className="iv-note" role="status">
                {status ||
                  (onSave
                    ? "Saved answers stay in your interview history."
                    : "Question practice is not saved to your history.")}
              </p>
            </section>
          )}
        </div>
        {unsaved && (
          <div className="ir-save" role="region" aria-label="Unsaved changes">
            <p>
              {blank ? "An answer cannot be empty." : "Unsaved corrections"}
            </p>
            <button
              type="button"
              className="iv-secondary"
              disabled={busy !== ""}
              onClick={() => {
                setTurns(saved);
                setEditing(null);
              }}
            >
              Discard
            </button>
            <button
              type="button"
              className="iv-primary"
              disabled={busy !== "" || blank}
              onClick={() => void save()}
            >
              {busy === "saving" ? "Saving…" : "Save corrections"}
            </button>
          </div>
        )}
      </div>
      {leaving && (
        <ConfirmDialog
          title="Leave without saving?"
          description="Your corrections have not been saved and will be lost."
          confirmLabel="Leave without saving"
          onCancel={() => setLeaving(null)}
          onConfirm={leaving}
        />
      )}
    </section>
  );
}
