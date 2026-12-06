import { useEffect, useRef, useState } from "react";
import { ApiError } from "../api/client";
import {
  getStructuredContext,
  getStructuredNext,
  createInterviewSession,
  saveInterviewSession,
  transcribeInterview,
  type InterviewContext,
  type StructuredStage,
  type StructuredTurn,
} from "../api/interview";
import { InterviewRecorder, type VoiceStatus } from "./InterviewRecorder";
import { InterviewReflection } from "./InterviewReflection";
import "./interview-studio.css";
import "./structured-interview.css";

const labels: Record<StructuredStage, string> = {
  introduction: "Introduction",
  introduction_followup: "Introduction follow-up",
  project: "Projects",
  project_followup: "Project follow-up",
  technical: "Role-specific technical",
  technical_followup: "Technical follow-up",
  final: "Final round",
  final_followup: "Final follow-up",
};
function message(error: unknown): string {
  if (error instanceof ApiError) {
    if (error.code === "INTERVIEW_ROLE_REQUIRED")
      return "Choose a target role in My profile before starting your interview.";
    if (error.code === "INTERVIEW_RESUME_REQUIRED")
      return "Upload and process a resume in My profile before starting your interview.";
    if (error.code === "INTERVIEW_RESUME_UNAVAILABLE")
      return "Your active resume is not ready or could not be read. Check it in My profile.";
    if (error.code === "INTERVIEW_CONTEXT_CHANGED")
      return "Your selected role or resume changed. Close this interview and start a new session.";
    if (error.code === "INTERVIEW_LLM_UNAVAILABLE")
      return "The local language model is unavailable. Start Ollama and check that qwen2.5:1.5b is installed.";
    if (error.code === "INTERVIEW_LLM_INVALID_OUTPUT")
      return "The local model did not produce a usable question. Try again.";
    if (error.code === "AUTHENTICATION_REQUIRED")
      return "Your session has expired. Sign in again.";
  }
  return "The interview could not continue. Check the local services and try again.";
}

export function StructuredInterview({
  token,
  onClose,
  onSinglePractice,
  displayName = "",
}: {
  token: string;
  onClose: () => void;
  onSinglePractice: () => void;
  displayName?: string;
}) {
  const [context, setContext] = useState<InterviewContext | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [confirmed, setConfirmed] = useState(false);
  const [speechTerms, setSpeechTerms] = useState("");
  const [finalRound, setFinalRound] = useState<"dsa" | "ai">("dsa");
  const [current, setCurrent] = useState<{
    stage: StructuredStage;
    question: string;
  } | null>(null);
  const [turns, setTurns] = useState<StructuredTurn[]>([]);
  const [pending, setPending] = useState<StructuredTurn | null>(null);
  const [busy, setBusy] = useState(false);
  const [busyText, setBusyText] = useState("");
  const [started, setStarted] = useState(false);
  const [recorderKey, setRecorderKey] = useState(0);
  const [voiceStatus, setVoiceStatus] = useState<VoiceStatus>("idle");
  const [liveTranscript, setLiveTranscript] = useState("");
  const [liveUnavailable, setLiveUnavailable] = useState(false);
  const [voiceLevel, setVoiceLevel] = useState(0);
  const [reflection, setReflection] = useState<StructuredTurn[] | null>(null);
  const [finishRequested, setFinishRequested] = useState(0);
  const [ending, setEnding] = useState(false);
  const [saveNotice, setSaveNotice] = useState("");
  const sessionId = useRef("");
  const endingRef = useRef(false);
  const transcriptRef = useRef<HTMLDivElement>(null);
  const [followTranscript, setFollowTranscript] = useState(true);
  const epoch = useRef(0);
  const running = useRef(false);

  useEffect(() => {
    const panel = transcriptRef.current;
    if (panel && followTranscript) panel.scrollTop = panel.scrollHeight;
  }, [turns, liveTranscript, pending, current, followTranscript]);

  async function save(
    history: StructuredTurn[],
    status: "in_progress" | "completed" | "ended_early",
  ) {
    if (!sessionId.current) throw new Error("Missing session");
    await saveInterviewSession(token, sessionId.current, status, history);
  }

  async function showResults(
    history: StructuredTurn[],
    status: "completed" | "ended_early",
    notice = "",
  ) {
    try {
      await save(history, status);
      setSaveNotice(notice);
    } catch {
      setSaveNotice(
        "Your transcript could not be saved. Use Save transcript before leaving this page.",
      );
    }
    running.current = false;
    setStarted(false);
    setEnding(false);
    setReflection(history);
  }

  useEffect(() => {
    let live = true;
    getStructuredContext(token)
      .then(
        (data) => {
          if (live) setContext(data);
        },
        (failure: unknown) => {
          if (live) setError(message(failure));
        },
      )
      .finally(() => {
        if (live) setLoading(false);
      });
    return () => {
      live = false;
      running.current = false;
      epoch.current += 1;
    };
  }, [token]);

  async function advance(history: StructuredTurn[], run: number) {
    if (!context) return;
    if (history.length) await save(history, "in_progress");
    if (endingRef.current) {
      await showResults(history, "ended_early");
      return;
    }
    setBusyText(
      history.length
        ? "Preparing the next question"
        : "Starting your interview",
    );
    const next = await getStructuredNext(token, context, finalRound, history);
    if (!running.current || run !== epoch.current) return;
    if (endingRef.current) {
      await showResults(history, "ended_early");
      return;
    }
    setTurns(history);
    setPending(null);
    if (next.done) {
      await showResults(history, "completed");
      return;
    }
    if (!next.question || !next.stage) throw new Error("Missing next question");
    const greeting = displayName.trim()
      ? `Hello, ${displayName.trim()}.`
      : "Hello.";
    const question =
      history.length === 0
        ? `${greeting} I'm your AI interviewer for this session. Take your time and feel free to speak naturally. ${next.question}`
        : `Thank you for sharing. ${next.question}`;
    setCurrent({ question, stage: next.stage });
    setLiveTranscript("");
    setLiveUnavailable(false);
    setVoiceLevel(0);
    setRecorderKey((key) => key + 1);
  }

  async function start() {
    if (!context || !confirmed || busy) return;
    const run = ++epoch.current;
    running.current = true;
    setStarted(true);
    setTurns([]);
    setPending(null);
    setCurrent(null);
    setError("");
    endingRef.current = false;
    setEnding(false);
    setSaveNotice("");
    sessionId.current = "";
    setBusy(true);
    try {
      sessionId.current = (
        await createInterviewSession(token, context.role_name)
      ).session_id;
      await advance([], run);
    } catch (failure) {
      if (run === epoch.current) {
        running.current = false;
        setStarted(false);
        setError(message(failure));
      }
    } finally {
      if (run === epoch.current) setBusy(false);
    }
  }

  async function finishAnswer(file: File) {
    if (!current || !running.current || busy) return;
    const run = epoch.current;
    setBusy(true);
    setBusyText("Transcribing your answer");
    setError("");
    let completed: StructuredTurn | null = null;
    try {
      const answer = await transcribeInterview(token, file, speechHints());
      if (!running.current || run !== epoch.current) return;
      if (!answer.trim() || answer.length > 4000) {
        if (endingRef.current) {
          await showResults(
            turns,
            "ended_early",
            "The answer in progress could not be transcribed; earlier answers are available.",
          );
          return;
        }
        setError(
          "The transcript is empty or too long. Please retry this question.",
        );
        return;
      }
      completed = { ...current, answer };
      setPending(completed);
      await advance([...turns, completed], run);
    } catch (failure) {
      if (run === epoch.current) {
        if (endingRef.current)
          await showResults(
            completed ? [...turns, completed] : turns,
            "ended_early",
            completed
              ? ""
              : "The answer in progress could not be transcribed; earlier answers are available.",
          );
        else setError(message(failure));
      }
    } finally {
      if (run === epoch.current) setBusy(false);
    }
  }

  async function updateLiveTranscript(file: File) {
    const run = epoch.current;
    try {
      const text = await transcribeInterview(token, file, speechHints());
      if (running.current && run === epoch.current) {
        setLiveTranscript(text);
        setLiveUnavailable(false);
      }
    } catch {
      if (running.current && run === epoch.current) setLiveUnavailable(true);
    }
  }

  function speechHints(): string {
    return [displayName, ...(context?.confirmed_skills ?? []), speechTerms]
      .filter(Boolean)
      .join(", ")
      .slice(0, 500);
  }

  async function retry() {
    if (!pending || busy || !running.current) return;
    const run = epoch.current;
    setBusy(true);
    setError("");
    try {
      await advance([...turns, pending], run);
    } catch (failure) {
      if (run === epoch.current) {
        if (endingRef.current)
          await showResults([...turns, pending], "ended_early");
        else setError(message(failure));
      }
    } finally {
      if (run === epoch.current) setBusy(false);
    }
  }

  function finishSession() {
    endingRef.current = true;
    setEnding(true);
    if (voiceStatus === "recording") {
      setFinishRequested((value) => value + 1);
    } else if (voiceStatus !== "processing" && !busy) {
      void showResults(pending ? [...turns, pending] : turns, "ended_early");
    }
  }

  if (reflection)
    return (
      <InterviewReflection
        token={token}
        questionId=""
        openingQuestion=""
        allowEvaluation={false}
        roleName={context?.role_name}
        backLabel="Back to interview setup"
        saveNotice={saveNotice}
        onSave={async (edited) => {
          const next = reflection.map((turn, index) => ({
            ...turn,
            answer: edited[index]?.answer ?? turn.answer,
          }));
          await save(next, endingRef.current ? "ended_early" : "completed");
          setReflection(next);
          setSaveNotice("");
        }}
        initialTurns={reflection.map((turn) => ({
          question: turn.question,
          answer: turn.answer,
          label: labels[turn.stage],
          stage: turn.stage,
        }))}
        onClose={onClose}
        onBack={() => {
          setReflection(null);
          setCurrent(null);
          setTurns([]);
          setPending(null);
          setError("");
        }}
      />
    );

  const phase = busy
    ? busyText
    : voiceStatus === "speaking"
      ? "Asking your question"
      : voiceStatus === "requesting"
        ? "Waiting for microphone permission"
        : voiceStatus === "recording"
          ? "Listening to your answer"
          : voiceStatus === "processing"
            ? "Preparing your recording"
            : "Ready when you are";
  return (
    <section
      className="voice-studio structured-interview"
      aria-labelledby="structured-title"
    >
      <aside className="studio-nav">
        <div className="studio-brand">
          <span>✦</span> CareerPilot
        </div>
        <div className="studio-nav-caption">YOUR PRACTICE SPACE</div>
        <button type="button" className="studio-back" onClick={onClose}>
          ← Back to workspace
        </button>
        <div className="studio-nav-active">◉ &nbsp; Structured interview</div>
        <div className="studio-nav-note">
          <span>✳</span>
          <strong>Make room to grow.</strong>
          <p>Practice out loud, one conversation at a time.</p>
        </div>
      </aside>
      <div className="studio-content">
        <header className="studio-header">
          <div>
            <span className="studio-dot" /> INTERVIEW PRACTICE{" "}
            <span className="studio-header-separator">/</span> RESEARCH PREVIEW
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close interview studio"
          >
            ×
          </button>
        </header>
        <div className="studio-layout">
          <div className="studio-main">
            <div className="studio-intro">
              <div>
                <p className="studio-kicker">A CONVERSATION BUILT AROUND YOU</p>
                <h2 id="structured-title">
                  Your interview<span>.</span>
                </h2>
                <p>
                  Introduction, projects, technical questions and a final round.
                </p>
              </div>
              <span className="studio-session-tag">✦ &nbsp; VOICE SESSION</span>
            </div>
            {!started && !current && (
              <div className="structured-setup">
                <p className="studio-kicker">BEFORE WE BEGIN</p>
                <h3>Make it yours.</h3>
                {loading && (
                  <p role="status">
                    Loading your selected role and active resume…
                  </p>
                )}
                {context && (
                  <>
                    <div className="structured-context">
                      <div>
                        <span>YOUR TARGET ROLE</span>
                        <strong>{context.role_name}</strong>
                      </div>
                      <div>
                        <span>ACTIVE RESUME</span>
                        <strong>{context.resume_name}</strong>
                      </div>
                    </div>
                    <p>
                      The interviewer uses your selected role, role skills,
                      confirmed skills, and the projects section of your active
                      resume. Your resume text and answer transcripts are sent
                      to your local language model.
                    </p>
                    <p>
                      Generated questions may misunderstand your resume or
                      invent details. You can correct the interviewer in your
                      answer.
                    </p>
                    <details>
                      <summary>See the project context</summary>
                      <p className="structured-excerpt">
                        {context.project_excerpt ||
                          "No clearly labeled projects section was found. The interviewer will ask you to describe a project instead."}
                      </p>
                    </details>
                    <label>
                      Final round{" "}
                      <select
                        value={finalRound}
                        onChange={(event) =>
                          setFinalRound(event.target.value as "dsa" | "ai")
                        }
                      >
                        <option value="dsa">
                          Data structures and algorithms
                        </option>
                        <option value="ai">AI and machine learning</option>
                      </select>
                    </label>
                    <p>
                      Explain your reasoning aloud. The DSA round uses a
                      prepared problem; follow-ups are generated locally. This
                      session does not execute code.
                    </p>
                    <label htmlFor="speech-terms">
                      Names and terms for transcription (optional)
                    </label>
                    <input
                      id="speech-terms"
                      type="text"
                      maxLength={300}
                      value={speechTerms}
                      onChange={(event) => setSpeechTerms(event.target.value)}
                      placeholder="e.g. project or company names"
                    />
                    <p>
                      Your profile name, confirmed skills, and these terms are
                      sent to the local speech model as hints. It can still make
                      mistakes.
                    </p>
                    <label className="interview-confirm">
                      <input
                        type="checkbox"
                        checked={confirmed}
                        onChange={(event) => setConfirmed(event.target.checked)}
                      />{" "}
                      Use this role and resume context for this local interview.
                      Save completed transcripts to my private interview
                      history.
                    </label>
                    <button
                      type="button"
                      className="structured-start"
                      disabled={!confirmed || busy}
                      onClick={() => void start()}
                    >
                      Start structured interview →
                    </button>
                  </>
                )}
                {error && <p role="alert">{error}</p>}
                <button
                  type="button"
                  className="structured-link"
                  onClick={onSinglePractice}
                >
                  Practice a single question instead ↗
                </button>
              </div>
            )}
            {(started || current) && (
              <>
                <div
                  className={`studio-stage voice-${busy ? "thinking" : voiceStatus}`}
                >
                  <div className="studio-stage-top">
                    <span>✳ &nbsp; CAREERPILOT INTERVIEWER</span>
                    <span className="studio-stage-index">
                      {current ? "LIVE CONVERSATION" : "GETTING READY"}
                    </span>
                  </div>
                  <div className="studio-orb" aria-hidden="true">
                    <div className="studio-orb-core">
                      <span>✦</span>
                    </div>
                    <div className="studio-orbit studio-orbit-one" />
                    <div className="studio-orbit studio-orbit-two" />
                  </div>
                  <p className="studio-question-label">
                    {current ? "YOUR INTERVIEWER" : "YOUR INTERVIEW"}
                  </p>
                  <h3 className="studio-question">
                    {current?.question ?? "Preparing your interview…"}
                  </h3>
                  <div className="studio-wave" aria-hidden="true">
                    {Array.from({ length: 36 }, (_, index) => (
                      <i
                        key={index}
                        style={{
                          height: `${voiceStatus === "recording" ? 5 + voiceLevel * (12 + ((index * 17 + 9) % 30)) : 8 + ((index * 17 + 9) % 30)}px`,
                        }}
                      />
                    ))}
                  </div>
                  <div className="studio-state" role="status">
                    <span className="studio-state-dot" />
                    {voiceStatus === "recording"
                      ? "🎙  "
                      : voiceStatus === "speaking"
                        ? "◖))  "
                        : ""}
                    {phase}
                  </div>
                </div>
                <div className="studio-controls">
                  {current && started && (
                    <InterviewRecorder
                      key={recorderKey}
                      autoStart
                      startDelay={current.stage === "introduction" ? 2500 : 0}
                      questionText={current.question}
                      disabled={busy || !!pending}
                      onStatusChange={setVoiceStatus}
                      onLevelChange={setVoiceLevel}
                      onLiveFile={updateLiveTranscript}
                      onLiveError={() => setLiveUnavailable(true)}
                      finishRequested={finishRequested}
                      onAbort={() => {
                        if (endingRef.current)
                          void showResults(
                            turns,
                            "ended_early",
                            "The answer in progress could not be recorded; earlier answers are available.",
                          );
                      }}
                      onRecording={() => {}}
                      onFile={(file) => void finishAnswer(file)}
                    />
                  )}
                  <button
                    type="button"
                    disabled={ending}
                    onClick={finishSession}
                  >
                    {ending
                      ? "Saving your interview…"
                      : "End interview & view results"}
                  </button>
                  {pending && error && (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void retry()}
                    >
                      Retry next question
                    </button>
                  )}
                </div>
                <p className="studio-privacy">
                  ✧ &nbsp; Transcripts may contain errors and are sent to the
                  local model without review during the conversation. Completed
                  transcripts are saved in your private interview history.
                </p>
                {error && <p role="alert">{error}</p>}
              </>
            )}
          </div>
          <aside className="studio-side">
            <div className="studio-side-heading">
              <div>
                <span className="studio-kicker">YOUR SESSION</span>
                <h3>Conversation</h3>
              </div>
              <span className="studio-side-icon">≋</span>
            </div>
            <div className="studio-transcript-header">
              <h4>Live transcript</h4>
              <span>
                {voiceStatus === "recording" ? "● LISTENING" : "SESSION"}
              </span>
            </div>
            <p className="studio-transcript-note">
              {liveUnavailable
                ? "Live preview is unavailable. Your answer will be transcribed when you finish."
                : "Words appear in short updates and may change when the answer is finalized."}
            </p>
            <div
              className="studio-conversation"
              ref={transcriptRef}
              onScroll={(event) => {
                const panel = event.currentTarget;
                setFollowTranscript(
                  panel.scrollHeight - panel.scrollTop - panel.clientHeight <
                    48,
                );
              }}
            >
              {turns.map((turn, index) => (
                <div className="studio-turn" key={index}>
                  <div className="studio-speaker">
                    <span>✦</span> INTERVIEWER
                  </div>
                  <p className="studio-question-bubble">{turn.question}</p>
                  <div className="studio-speaker studio-you">
                    <span>○</span> YOU
                  </div>
                  <p className="studio-answer-bubble">{turn.answer}</p>
                </div>
              ))}
              {pending && (
                <p className="studio-answer-bubble">{pending.answer}</p>
              )}
              {current && started && !pending && (
                <div className="studio-turn">
                  <div className="studio-speaker">
                    <span>✦</span> INTERVIEWER
                  </div>
                  <p className="studio-question-bubble">{current.question}</p>
                  <div className="studio-speaker studio-you">
                    <span>●</span> YOU
                  </div>
                  <p
                    className="studio-answer-bubble live-answer"
                    aria-live="polite"
                  >
                    {liveTranscript ||
                      (voiceStatus === "recording"
                        ? "Listening for your answer…"
                        : "Your answer will appear here.")}
                  </p>
                </div>
              )}
            </div>
            <div className="studio-side-foot">
              <span>◈</span>
              <div>
                <strong>Local practice</strong>
                <p>Completed answers are saved to your interview history.</p>
              </div>
            </div>
          </aside>
        </div>
      </div>
    </section>
  );
}
