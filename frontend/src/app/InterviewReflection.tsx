import { useState } from "react";
import { ApiError } from "../api/client";
import {
  evaluateInterview,
  getStructuredFeedback,
  type InterviewFeedback,
  type StructuredFeedback,
  type StructuredStage,
} from "../api/interview";
import "./interview-reflection.css";

export type ReflectionTurn = {
  question: string;
  answer: string;
  label?: string;
  stage?: StructuredStage;
};

export function InterviewReflection({
  token,
  questionId,
  openingQuestion,
  initialTurns,
  onBack,
  onClose,
  allowEvaluation = true,
  onSave,
  saveNotice = "",
  backLabel = "Back to interview",
  roleName = "",
}: {
  token: string;
  questionId: string;
  openingQuestion: string;
  initialTurns: ReflectionTurn[];
  onBack: (turns: ReflectionTurn[]) => void;
  onClose?: () => void;
  allowEvaluation?: boolean;
  onSave?: (turns: ReflectionTurn[]) => Promise<void>;
  saveNotice?: string;
  backLabel?: string;
  roleName?: string;
}) {
  const [turns, setTurns] = useState(initialTurns);
  const [selected, setSelected] = useState(0);
  const [reviewed, setReviewed] = useState(false);
  const [feedback, setFeedback] = useState<InterviewFeedback | null>(null);
  const [structuredFeedback, setStructuredFeedback] =
    useState<StructuredFeedback | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [saveStatus, setSaveStatus] = useState("");
  const current = turns[selected];
  const openingIndex = allowEvaluation
    ? turns.findIndex((turn) => turn.question === openingQuestion)
    : -1;
  const opening = turns[openingIndex];

  async function evaluate() {
    if (!opening || !reviewed || !opening.answer.trim()) return;
    setBusy(true);
    setError("");
    setFeedback(null);
    try {
      setFeedback(await evaluateInterview(token, questionId, opening.answer));
    } catch (failure) {
      setError(
        failure instanceof ApiError && failure.code === "INTERVIEW_UNAVAILABLE"
          ? "The local MiniLM model is unavailable. Check the interview setup and try again."
          : "Feedback could not be generated. Please try again.",
      );
    } finally {
      setBusy(false);
    }
  }

  async function saveEdits() {
    if (!onSave) return;
    setBusy(true);
    setSaveStatus("");
    try {
      await onSave(turns);
      setSaveStatus("Transcript saved to your interview history.");
    } catch {
      setSaveStatus(
        "Could not save the transcript. Please try again before leaving.",
      );
    } finally {
      setBusy(false);
    }
  }

  async function evaluateStructured() {
    if (
      !reviewed ||
      !roleName ||
      !turns.length ||
      turns.some((turn) => !turn.stage || !turn.answer.trim())
    )
      return;
    setBusy(true);
    setError("");
    setStructuredFeedback(null);
    try {
      setStructuredFeedback(
        await getStructuredFeedback(
          token,
          roleName,
          turns.map((turn) => ({
            stage: turn.stage!,
            question: turn.question,
            answer: turn.answer,
          })),
        ),
      );
    } catch (failure) {
      setError(
        failure instanceof ApiError &&
          failure.code === "INTERVIEW_LLM_UNAVAILABLE"
          ? "The local language model is unavailable. Start Ollama and try again."
          : "Feedback could not be generated. Please try again.",
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="reflection" aria-labelledby="reflection-title">
      <aside className="reflection-nav">
        <div className="reflection-brand">
          <span>✦</span> CareerPilot
        </div>
        <p>YOUR PRACTICE SPACE</p>
        <button type="button" onClick={() => onBack(turns)}>
          ← {backLabel}
        </button>
        <div className="reflection-nav-active">
          ✧ &nbsp; Interview reflection
        </div>
        <div className="reflection-nav-note">
          <span>✳</span>
          <strong>Practice. Reflect. Grow.</strong>
          <p>Give yourself room to improve, one answer at a time.</p>
        </div>
      </aside>
      <div className="reflection-content">
        <header className="reflection-header">
          <span>
            <i /> INTERVIEW PRACTICE &nbsp; / &nbsp; RESEARCH PREVIEW
          </span>
          {onClose && (
            <button
              type="button"
              onClick={onClose}
              aria-label="Close interview reflection"
            >
              ×
            </button>
          )}
        </header>
        <div className="reflection-layout">
          <main className="reflection-main">
            <button
              type="button"
              className="reflection-back"
              onClick={() => onBack(turns)}
            >
              ← {backLabel}
            </button>
            <p className="reflection-eyebrow">
              YOUR INTERVIEW / A MOMENT TO REFLECT
            </p>
            <h1 id="reflection-title">
              Your interview,
              <br /> <em>in perspective.</em>
            </h1>
            <p className="reflection-intro">
              Good practice doesn't end with the last question. Review what you
              said and find a place to go deeper.
            </p>
            {!allowEvaluation && (
              <p className="reflection-intro">
                <strong>
                  {turns.length} completed{" "}
                  {turns.length === 1 ? "answer" : "answers"}
                </strong>{" "}
                · Select a question in the transcript to read or correct your
                answer.
              </p>
            )}
            {saveNotice && <p role="alert">{saveNotice}</p>}
            <div className="reflection-notice">
              <span>✳</span>
              <p>
                <strong>Research preview</strong>
                <br />
                {allowEvaluation
                  ? "Similarity and keyword matches are exploratory signals, not a correctness score or hiring decision."
                  : "Practice estimates are generated from your reviewed transcript and are not validated scores or hiring decisions. English feedback covers wording only, not pronunciation or accent."}
              </p>
            </div>
            <section className="reflection-feature">
              <div className="reflection-feature-top">
                <span>
                  ✦ &nbsp;{" "}
                  {allowEvaluation ? "OPENING ANSWER" : "YOUR CONVERSATION"}
                </span>
                <span>01 / REFLECT</span>
              </div>
              <h2>
                {feedback
                  ? "A closer look at your answer."
                  : "Start with what you said."}
              </h2>
              <p>
                {feedback
                  ? "These signals compare your reviewed opening answer with a draft reference. Use them as prompts for reflection."
                  : opening
                    ? "Review your transcript, correct anything the microphone missed, then confirm it to explore research feedback."
                    : allowEvaluation
                      ? "No completed opening answer is available yet. Return to the interview to practice a question."
                      : "Review and correct every answer, then request feedback for this conversation."}
              </p>
              {!allowEvaluation && turns.length > 0 && (
                <div className="reflection-evaluate">
                  <label>
                    <input
                      type="checkbox"
                      checked={reviewed}
                      disabled={busy}
                      onChange={(event) => {
                        setReviewed(event.target.checked);
                        if (!event.target.checked) setStructuredFeedback(null);
                      }}
                    />{" "}
                    I reviewed and corrected the interview transcript.
                  </label>
                  <button
                    type="button"
                    disabled={
                      busy ||
                      !reviewed ||
                      !roleName ||
                      turns.some((turn) => !turn.stage || !turn.answer.trim())
                    }
                    onClick={() => void evaluateStructured()}
                  >
                    {busy
                      ? "Generating feedback…"
                      : "Generate practice feedback"}
                  </button>
                  <small>
                    Feedback is generated locally and can be regenerated from
                    interview history. It is not saved.
                  </small>
                </div>
              )}
              {structuredFeedback && (
                <div
                  className="structured-feedback"
                  aria-label="Interview practice feedback"
                >
                  {structuredFeedback.categories.map((item) => (
                    <article key={item.key}>
                      <h3>{item.label}</h3>
                      <small>{item.basis}</small>
                      <strong>
                        {item.score === null
                          ? "Not scored"
                          : `${item.score} / 10`}
                      </strong>
                      {item.evidence && (
                        <p>
                          <b>From your answer:</b> “{item.evidence}”
                        </p>
                      )}
                      <p>
                        <b>Practice next:</b> {item.recommendation}
                      </p>
                    </article>
                  ))}
                </div>
              )}
              {feedback && (
                <div className="reflection-metrics">
                  <div>
                    <small>MINILM SIMILARITY</small>
                    <strong>{feedback.semantic_similarity.toFixed(3)}</strong>
                    <span>Similarity, not a grade</span>
                  </div>
                  <div>
                    <small>KEYWORD GROUPS</small>
                    <strong>
                      {
                        feedback.concept_keyword_groups.filter(
                          (group) => group.matched,
                        ).length
                      }{" "}
                      / {feedback.concept_keyword_groups.length}
                    </strong>
                    <span>Exact phrase matching</span>
                  </div>
                </div>
              )}
              {opening && (
                <div className="reflection-evaluate">
                  <label>
                    <input
                      type="checkbox"
                      checked={reviewed}
                      disabled={busy}
                      onChange={(event) => {
                        setReviewed(event.target.checked);
                        if (!event.target.checked) setFeedback(null);
                      }}
                    />{" "}
                    I reviewed and corrected the opening answer.
                  </label>
                  <button
                    type="button"
                    disabled={busy || !reviewed || !opening.answer.trim()}
                    onClick={() => void evaluate()}
                  >
                    {busy
                      ? "Generating feedback…"
                      : "Explore research feedback"}{" "}
                    <span>↗</span>
                  </button>
                </div>
              )}
              {error && (
                <p className="reflection-error" role="alert">
                  {error}
                </p>
              )}
            </section>
            <div className="reflection-cards">
              <article>
                <span className="reflection-card-icon">◌</span>
                <h3>What was mentioned</h3>
                {feedback ? (
                  <ul>
                    {feedback.concept_keyword_groups
                      .filter((group) => group.matched)
                      .map((group, index) => (
                        <li key={index}>{group.aliases.join(" · ")}</li>
                      ))}
                    {!feedback.concept_keyword_groups.some(
                      (group) => group.matched,
                    ) && <li>No exact keyword groups matched.</li>}
                  </ul>
                ) : (
                  <p>
                    {allowEvaluation
                      ? "Matched keyword groups will appear after you review your opening answer."
                      : "Review your answers in the transcript to see what you discussed."}
                  </p>
                )}
              </article>
              <article>
                <span className="reflection-card-icon purple">◇</span>
                <h3>Ideas to revisit</h3>
                {feedback ? (
                  <ul>
                    {feedback.concept_keyword_groups
                      .filter((group) => !group.matched)
                      .map((group, index) => (
                        <li key={index}>{group.aliases.join(" · ")}</li>
                      ))}
                    {feedback.concept_keyword_groups.every(
                      (group) => group.matched,
                    ) && <li>All keyword groups matched.</li>}
                  </ul>
                ) : (
                  <p>
                    {allowEvaluation
                      ? "Unmatched keywords can guide another look; they may be present in different words."
                      : "Consider which answers you would like to expand on in your next session."}
                  </p>
                )}
              </article>
              <article>
                <span className="reflection-card-icon mint">↗</span>
                <h3>Your next practice</h3>
                <p>
                  Pick a question, explain your reasoning aloud, and explore the
                  trade-offs in your answer.
                </p>
                <button type="button" onClick={() => onBack(turns)}>
                  Return to practice →
                </button>
              </article>
            </div>
            {feedback && (
              <p className="reflection-reference">
                <strong>Draft reference:</strong> {feedback.reference}
                <br />
                Keyword matching can miss paraphrases and cannot detect
                contradictions. Long answers can be truncated.
              </p>
            )}
            <div className="reflection-footer">
              <span>✦ &nbsp; Progress is personal. Keep showing up.</span>
              <span>CAREERPILOT / REFLECT</span>
            </div>
          </main>
          <aside
            className="reflection-transcript"
            aria-label="Interview transcript"
          >
            <div className="reflection-transcript-head">
              <div>
                <p>YOUR CONVERSATION</p>
                <h2>Interview transcript</h2>
              </div>
              <span>≋</span>
            </div>
            <p className="reflection-transcript-intro">
              Select an answer to correct it.{" "}
              {onSave
                ? "Save your changes to update your interview history."
                : "Your edits stay in this session only."}
            </p>
            {turns.length === 0 ? (
              <div className="reflection-empty">
                <span>✧</span>
                <strong>No answers to review yet</strong>
                <p>
                  Finish an answer in the interview studio and it will appear
                  here.
                </p>
              </div>
            ) : (
              <>
                <div className="reflection-turn-list">
                  {turns.map((turn, index) => (
                    <button
                      type="button"
                      key={index}
                      className={selected === index ? "selected" : ""}
                      onClick={() => setSelected(index)}
                    >
                      <span>{String(index + 1).padStart(2, "0")}</span>
                      <div>
                        <strong>
                          {turn.label ??
                            (index === 0 && turn.question === openingQuestion
                              ? "Opening question"
                              : "Follow-up question")}
                        </strong>
                        <small>{turn.question}</small>
                      </div>
                      <b>↗</b>
                    </button>
                  ))}
                </div>
                {current && (
                  <div className="reflection-editor">
                    <span>✦ &nbsp; INTERVIEWER</span>
                    <p>{current.question}</p>
                    <label htmlFor="reflection-answer">
                      YOUR ANSWER · EDIT TRANSCRIPT
                    </label>
                    <textarea
                      id="reflection-answer"
                      rows={7}
                      maxLength={20000}
                      disabled={busy}
                      value={current.answer}
                      onChange={(event) => {
                        const answer = event.target.value;
                        setTurns((values) =>
                          values.map((turn, index) =>
                            index === selected ? { ...turn, answer } : turn,
                          ),
                        );
                        if (!allowEvaluation) {
                          setReviewed(false);
                          setStructuredFeedback(null);
                        }
                        if (selected === openingIndex) {
                          setReviewed(false);
                          setFeedback(null);
                        }
                      }}
                    />
                    <small>
                      Transcription can make mistakes. Check your answer before
                      using feedback.
                    </small>
                    {onSave && (
                      <>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => void saveEdits()}
                        >
                          {busy ? "Saving…" : "Save transcript"}
                        </button>
                        {saveStatus && <p role="status">{saveStatus}</p>}
                      </>
                    )}
                  </div>
                )}
              </>
            )}
            <div className="reflection-local">
              <span>◈</span>
              <p>
                <strong>
                  {onSave
                    ? "Private interview history"
                    : "Private to this session"}
                </strong>
                <br />
                {onSave
                  ? "Your saved transcript is available from your interview history."
                  : "Your transcript is not saved as interview history."}
              </p>
            </div>
          </aside>
        </div>
      </div>
    </section>
  );
}
