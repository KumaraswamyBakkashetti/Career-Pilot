import { useEffect, useRef, useState, type CSSProperties } from "react";
import { ApiError } from "../api/client";
import {
  checkInterviewSpeech,
  correctInterviewTranscript,
  createInterviewSession,
  finishInterviewSession,
  getStructuredContext,
  listInterviewSessions,
  retryTemporary,
  submitInterviewAnswer,
  transcribeInterview,
  type InterviewContext,
  type InterviewSession,
  type StructuredQuestion,
  type StructuredTurn,
} from "../api/interview";
import {
  InterviewRecorder,
  MAX_ANSWER_SECONDS,
  type ListeningHint,
  type VoiceStatus,
} from "./InterviewRecorder";
import { InterviewReflection } from "./InterviewReflection";
import {
  InterviewSetup,
  type InterviewPreferences,
  type SpeechState,
} from "./InterviewSetup";
import { ROUNDS, STAGE_LABELS } from "./interviewRounds";
import { ConfirmDialog } from "./ui/ConfirmDialog";
import { CloseIcon, MicIcon, SparkleIcon } from "./ui/Icons";
import "./interview-studio.css";
import "./structured-interview.css";

const MAX_ANSWER_LENGTH = 4000;
const LOW_TIME_SECONDS = 20;
const MAX_HINTS_LENGTH = 500;

function formatQuestion(
  { stage, question }: StructuredQuestion,
  historyLength: number,
  displayName: string,
  roleName: string,
  resumed: boolean,
): string {
  if (resumed && historyLength > 0) return `Welcome back. ${question}`;
  if (historyLength === 0) {
    const greeting = displayName.trim()
      ? `Hello, ${displayName.trim()}.`
      : "Hello.";
    return `${greeting} I'm your AI interviewer for this session. Take your time and feel free to speak naturally. ${question}`;
  }
  if (stage.endsWith("_followup")) return question;
  if (stage === "project")
    return `Let's talk about your project experience. ${question}`;
  if (stage === "technical")
    return `Now let's cover technical concepts for ${roleName}. ${question}`;
  if (stage === "final") return `For our final round: ${question}`;
  return question;
}

function formatDuration(seconds: number): string {
  const mins = Math.floor(seconds / 60);
  const secs = String(seconds % 60).padStart(2, "0");
  return `${mins}:${secs}`;
}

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
    if (error.code === "INTERVIEW_BUSY")
      return "The interview service is busy. Wait a moment, then try again.";
    if (error.code === "INTERVIEW_STATE_CHANGED")
      return "This interview was changed in another tab. Open it from your interview history.";
    if (error.code === "AUTHENTICATION_REQUIRED")
      return "Your session ended. Sign in, then try again. Your answer is still here.";
    if (error.code === "NETWORK_ERROR")
      return "The server could not be reached. Check your connection, then try again.";
  }
  return "The interview could not continue. Check the local services and try again.";
}

type Question = StructuredQuestion & { spoken: string };
type Draft = { text: string; title: string };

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
  const [speech, setSpeech] = useState<SpeechState>("checking");
  const [resumable, setResumable] = useState<InterviewSession | null>(null);
  const [preferences, setPreferences] = useState<InterviewPreferences>({
    readAloud: true,
    autoFinish: true,
    review: false,
    typing: false,
  });
  const [speechTerms, setSpeechTerms] = useState("");
  const [finalRound, setFinalRound] = useState<"dsa" | "ai">("dsa");
  const [roleName, setRoleName] = useState("");
  const [current, setCurrent] = useState<Question | null>(null);
  const [turns, setTurns] = useState<StructuredTurn[]>([]);
  const [pending, setPending] = useState<StructuredTurn | null>(null);
  /** An answer being typed or checked. While set, the recorder is not shown. */
  const [draft, setDraft] = useState<Draft | null>(null);
  /** A recording whose transcription failed, kept so nothing has to be said twice. */
  const [unsentAudio, setUnsentAudio] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [busyText, setBusyText] = useState("");
  const [started, setStarted] = useState(false);
  const [recorderKey, setRecorderKey] = useState(0);
  const [voiceStatus, setVoiceStatus] = useState<VoiceStatus>("idle");
  const [live, setLive] = useState({ settled: "", changing: "" });
  const [liveUnavailable, setLiveUnavailable] = useState(false);
  const [hint, setHint] = useState<ListeningHint>(null);
  const [elapsedSeconds, setElapsedSeconds] = useState(0);
  const [voiceLevel, setVoiceLevel] = useState(0);
  const [reflection, setReflection] = useState<StructuredTurn[] | null>(null);
  const [finishRequested, setFinishRequested] = useState(0);
  const [ending, setEnding] = useState(false);
  const [asking, setAsking] = useState<"end" | "leave" | null>(null);
  const [saveNotice, setSaveNotice] = useState("");
  const [resultsId, setResultsId] = useState("");
  const sessionId = useRef("");
  const endingRef = useRef(false);
  const conversation = useRef<HTMLDivElement>(null);
  const words = useRef<HTMLDivElement>(null);
  const [follow, setFollow] = useState(true);
  const epoch = useRef(0);
  const running = useRef(false);
  const typing = preferences.typing || speech === "unavailable";

  useEffect(() => {
    const panel = conversation.current;
    if (panel && follow) panel.scrollTop = panel.scrollHeight;
  }, [turns, pending, follow]);

  useEffect(() => {
    if (words.current) words.current.scrollTop = words.current.scrollHeight;
  }, [live]);

  useEffect(() => {
    let active = true;
    // Browsers load their voices on first use, so ask before the first question.
    window.speechSynthesis?.getVoices?.();
    getStructuredContext(token)
      .then(
        (data) => {
          if (active) setContext(data);
        },
        (failure: unknown) => {
          if (active) setError(message(failure));
        },
      )
      .finally(() => {
        if (active) setLoading(false);
      });
    checkInterviewSpeech(token).then(
      () => {
        if (active) setSpeech("ready");
      },
      () => {
        if (active) setSpeech("unavailable");
      },
    );
    listInterviewSessions(token).then(
      (sessions) => {
        if (active)
          setResumable(
            sessions.find((item) => item.status === "in_progress") ?? null,
          );
      },
      () => {}, // Continuing is optional, so a failure here must not block a new interview.
    );
    return () => {
      active = false;
      running.current = false;
      epoch.current += 1;
    };
  }, [token]);

  function openResults(history: StructuredTurn[], notice = "") {
    setSaveNotice(notice);
    running.current = false;
    setStarted(false);
    setEnding(false);
    setResumable(null);
    setResultsId(sessionId.current);
    setReflection(history);
  }

  async function endEarly(lastAnswer: StructuredTurn | null, notice = "") {
    try {
      const session = await retryTemporary(() =>
        finishInterviewSession(
          token,
          sessionId.current,
          lastAnswer
            ? { turn_index: turns.length, answer: lastAnswer.answer }
            : undefined,
        ),
      );
      openResults(session.turns, notice);
    } catch {
      openResults(
        lastAnswer ? [...turns, lastAnswer] : turns,
        "We could not reach the server to finish this interview. Answers from earlier questions are already saved.",
      );
    }
  }

  /** Put the current question back at its starting point, ready for a new answer. */
  function listenAgain() {
    setDraft(null);
    setUnsentAudio(null);
    setError("");
    setLive({ settled: "", changing: "" });
    setLiveUnavailable(false);
    setHint(null);
    setElapsedSeconds(0);
    setVoiceLevel(0);
    setRecorderKey((key) => key + 1);
  }

  function writeAnswer(text = "", title = "Type your answer") {
    setVoiceStatus("idle");
    setHint(null);
    setError("");
    setUnsentAudio(null);
    setDraft({ text, title });
  }

  async function show(session: InterviewSession, run: number, resumed = false) {
    if (!running.current || run !== epoch.current) return;
    setTurns(session.turns);
    setPending(null);
    if (session.status !== "in_progress") {
      openResults(session.turns);
      return;
    }
    if (endingRef.current) {
      await endEarly(null);
      return;
    }
    const next = session.current;
    if (!next) throw new Error("Missing next question");
    setCurrent({
      ...next,
      spoken: formatQuestion(
        next,
        session.turns.length,
        displayName,
        session.role_name,
        resumed,
      ),
    });
    listenAgain();
    if (typing) writeAnswer();
  }

  async function open(load: () => Promise<InterviewSession>, resumed = false) {
    if (busy) return;
    const run = ++epoch.current;
    running.current = true;
    endingRef.current = false;
    sessionId.current = "";
    setStarted(true);
    setTurns([]);
    setPending(null);
    setCurrent(null);
    setError("");
    setEnding(false);
    setSaveNotice("");
    setBusy(true);
    setBusyText(resumed ? "Opening your interview" : "Starting your interview");
    try {
      const session = await load();
      sessionId.current = session.session_id;
      setRoleName(session.role_name);
      await show(session, run, resumed);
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

  function start() {
    if (context && confirmed)
      void open(() => createInterviewSession(token, context, finalRound));
  }

  function resume(session: InterviewSession) {
    const last = session.turns.at(-1);
    void open(async () => {
      // Without a question, the last answer was saved but the next one never arrived.
      if (session.current || !last) return session;
      return submitInterviewAnswer(
        token,
        session.session_id,
        session.turns.length - 1,
        last.answer,
      );
    }, true);
  }

  /** Save one answer and move on. Safe to repeat, because the server recognises it. */
  async function submit(answer: StructuredTurn) {
    const run = epoch.current;
    setPending(answer);
    setDraft(null);
    setBusy(true);
    setBusyText("Preparing the next question");
    setError("");
    try {
      const session = await retryTemporary(() =>
        submitInterviewAnswer(
          token,
          sessionId.current,
          turns.length,
          answer.answer,
        ),
      );
      await show(session, run);
    } catch (failure) {
      if (run !== epoch.current) return;
      if (endingRef.current) await endEarly(answer);
      else setError(message(failure));
    } finally {
      if (run === epoch.current) setBusy(false);
    }
  }

  function answerWith(text: string): StructuredTurn | null {
    if (!current || !text.trim()) return null;
    return {
      stage: current.stage,
      question: current.question,
      answer: text.trim().slice(0, MAX_ANSWER_LENGTH),
    };
  }

  async function finishAnswer(file: File) {
    if (!current || !running.current || busy) return;
    const run = epoch.current;
    setBusy(true);
    setBusyText("Writing down your answer");
    setError("");
    setUnsentAudio(null);
    const unheard =
      "The answer in progress could not be transcribed; earlier answers are available.";
    let answer: StructuredTurn | null = null;
    try {
      const text = await retryTemporary(() =>
        transcribeInterview(token, file, speechHints(true)),
      );
      if (!running.current || run !== epoch.current) return;
      answer = answerWith(text);
      if (endingRef.current) {
        await endEarly(answer, answer ? "" : unheard);
        return;
      }
      if (!answer) {
        writeAnswer("", "We didn't catch any words. Record again or type it");
        return;
      }
      if (preferences.review) {
        writeAnswer(answer.answer, "Check your answer");
        return;
      }
    } catch (failure) {
      if (!running.current || run !== epoch.current) return;
      if (endingRef.current) {
        await endEarly(null, unheard);
        return;
      }
      setUnsentAudio(file);
      setError(
        failure instanceof ApiError &&
          failure.code === "AUTHENTICATION_REQUIRED"
          ? message(failure)
          : "Your answer was recorded, but it could not be turned into text.",
      );
    } finally {
      if (run === epoch.current) setBusy(false);
    }
    if (answer) await submit(answer);
  }

  async function transcribePreview(part: File): Promise<string | null> {
    const run = epoch.current;
    try {
      const text = await transcribeInterview(
        token,
        part,
        speechHints(),
        "preview",
      );
      if (run === epoch.current) setLiveUnavailable(false);
      return text;
    } catch {
      return null;
    }
  }

  /** Words the speech model should expect, most important first, never cut in half. */
  function speechHints(final = false): string {
    const terms = new Set(
      [
        ...speechTerms.split(","),
        displayName,
        ...(context?.confirmed_skills ?? []),
        // Short live pieces are easily swayed, so they only get the person's own words.
        ...(final ? (context?.role_skills ?? []) : []),
      ]
        .map((term) => term.trim())
        .filter(Boolean),
    );
    let hints = "";
    for (const term of terms) {
      const longer = hints ? `${hints}, ${term}` : term;
      if (longer.length <= MAX_HINTS_LENGTH) hints = longer;
    }
    return hints;
  }

  function endInterview() {
    setAsking(null);
    endingRef.current = true;
    setEnding(true);
    if (voiceStatus === "recording") setFinishRequested((value) => value + 1);
    else if (voiceStatus !== "processing" && !busy)
      void endEarly(
        pending ?? answerWith(draft?.text ?? ""),
        unsentAudio
          ? "The answer in progress could not be transcribed; earlier answers are available."
          : "",
      );
  }

  if (reflection)
    return (
      <InterviewReflection
        token={token}
        sessionId={resultsId}
        autoScore
        roleName={roleName}
        backLabel="Back to interview setup"
        notice={saveNotice}
        onSave={async (edited) => {
          await correctInterviewTranscript(
            token,
            resultsId,
            edited.map((turn) => turn.answer),
          );
          setSaveNotice("");
        }}
        initialTurns={reflection.map((turn) => ({
          question: turn.question,
          answer: turn.answer,
          label: STAGE_LABELS[turn.stage],
          stage: turn.stage,
        }))}
        onClose={onClose}
        onBack={() => {
          setReflection(null);
          setCurrent(null);
          setTurns([]);
          setPending(null);
          setDraft(null);
          setError("");
        }}
      />
    );

  const recording = voiceStatus === "recording";
  const phase = ending
    ? "Saving your interview"
    : busy
      ? busyText
      : draft
        ? "Your turn to write"
        : error
          ? "Paused"
          : {
              idle: "Ready when you are",
              speaking: "Asking your question",
              requesting: "Waiting for microphone permission",
              recording: "Listening",
              processing: "Preparing your recording",
            }[voiceStatus];
  const mood = busy ? "thinking" : draft ? "idle" : voiceStatus;
  const liveText = [live.settled, live.changing].filter(Boolean).join(" ");
  const secondsLeft = Math.max(0, MAX_ANSWER_SECONDS - elapsedSeconds);
  const wordCount = liveText ? liveText.split(/\s+/).length : 0;

  if (!started)
    return (
      <section
        className="voice-studio structured-interview"
        aria-labelledby="structured-title"
      >
        <div className="iv-page">
          <header className="iv-header">
            <strong>Interview practice</strong>
            <button
              type="button"
              className="iv-icon-button"
              onClick={onClose}
              aria-label="Close interview studio"
            >
              <CloseIcon size={20} />
            </button>
          </header>
          <InterviewSetup
            context={context}
            loading={loading}
            error={error}
            busy={busy}
            speech={speech}
            resumable={resumable}
            finalRound={finalRound}
            onFinalRound={setFinalRound}
            speechTerms={speechTerms}
            onSpeechTerms={setSpeechTerms}
            confirmed={confirmed}
            onConfirmed={setConfirmed}
            preferences={preferences}
            onPreferences={setPreferences}
            onStart={start}
            onResume={resume}
            onSinglePractice={onSinglePractice}
          />
        </div>
      </section>
    );

  return (
    <section
      className="voice-studio structured-interview"
      aria-labelledby="structured-title"
    >
      <div className="iv-page iv-live">
        <header className="iv-header">
          <div>
            <strong>{roleName || "Interview"}</strong>
            <span>Question {turns.length + 1}</span>
          </div>
          <button
            type="button"
            className="iv-secondary iv-end"
            disabled={ending || !current}
            onClick={() => setAsking("end")}
          >
            {ending ? "Saving…" : "End interview"}
          </button>
          <button
            type="button"
            className="iv-icon-button"
            onClick={() => setAsking("leave")}
            aria-label="Close interview studio"
          >
            <CloseIcon size={20} />
          </button>
        </header>
        <ol className="iv-progress" aria-label="Interview progress">
          {ROUNDS.map((round, index) => {
            const active = index + 1 === current?.round_index;
            const complete = index + 1 < (current?.round_index ?? 0);
            return (
              <li
                key={round.key}
                className={complete ? "complete" : active ? "current" : ""}
                aria-current={active ? "step" : undefined}
              >
                <strong>{round.title}</strong>
                <small>
                  {complete
                    ? "Done"
                    : active && current?.stage.endsWith("_followup")
                      ? "Follow-up"
                      : (active && current?.focus) || round.detail}
                </small>
              </li>
            );
          })}
        </ol>
        <div className="iv-body">
          <div
            className={`iv-stage voice-${mood}`}
            style={{ "--voice-level": voiceLevel } as CSSProperties}
          >
            <div className="iv-interviewer">
              <div className="iv-orb" aria-hidden="true">
                <span />
                <i>
                  <SparkleIcon size={24} />
                </i>
              </div>
              <p className="iv-phase" role="status">
                {recording && <MicIcon size={14} />}
                {phase}
              </p>
            </div>
            <h1
              key={current?.question ?? "preparing"}
              id="structured-title"
              className="iv-question"
            >
              {current?.spoken ?? "Preparing your interview…"}
            </h1>
            {draft ? (
              <form
                className="iv-answer iv-draft"
                onSubmit={(event) => {
                  event.preventDefault();
                  const answer = answerWith(draft.text);
                  if (answer && !busy) void submit(answer);
                }}
              >
                <label htmlFor="answer-draft">{draft.title}</label>
                <textarea
                  id="answer-draft"
                  autoFocus
                  value={draft.text}
                  maxLength={MAX_ANSWER_LENGTH}
                  disabled={busy}
                  onChange={(event) =>
                    setDraft({ ...draft, text: event.target.value })
                  }
                />
                <div className="iv-actions">
                  <button
                    type="submit"
                    className="iv-primary"
                    disabled={busy || !draft.text.trim()}
                  >
                    Send answer
                  </button>
                  {speech !== "unavailable" && (
                    <button
                      type="button"
                      className="iv-secondary"
                      disabled={busy}
                      onClick={listenAgain}
                    >
                      Record instead
                    </button>
                  )}
                </div>
              </form>
            ) : (
              <>
                <div
                  className={`iv-answer${recording ? " active" : ""}`}
                  data-testid="live-transcript"
                >
                  <div className="iv-answer-head">
                    <span>{pending ? "Your answer" : "Live transcript"}</span>
                    {recording && (
                      <span
                        className={
                          secondsLeft <= LOW_TIME_SECONDS ? "iv-low-time" : ""
                        }
                      >
                        {wordCount > 0 && `${wordCount} words · `}
                        {secondsLeft <= LOW_TIME_SECONDS
                          ? `${secondsLeft}s left`
                          : `${formatDuration(elapsedSeconds)} / ${formatDuration(MAX_ANSWER_SECONDS)}`}
                      </span>
                    )}
                  </div>
                  <div className="iv-words" ref={words}>
                    {pending ? (
                      <p>{pending.answer}</p>
                    ) : liveText ? (
                      <p>
                        {live.settled}{" "}
                        <span className="iv-changing">{live.changing}</span>
                      </p>
                    ) : (
                      <p className="iv-placeholder">
                        {!recording
                          ? busy
                            ? "One moment…"
                            : "Your words will appear here as you speak."
                          : liveUnavailable
                            ? "Live text is unavailable right now. Keep going, your full answer is being recorded."
                            : "Start speaking when you're ready."}
                      </p>
                    )}
                  </div>
                  <div className="iv-hint" role="status">
                    {hint?.kind === "finishing" &&
                      `Finishing in ${hint.seconds}s. Keep talking to continue.`}
                    {hint?.kind === "not-heard" &&
                      "We can't hear you yet. Check that the right microphone is on, or type your answer."}
                  </div>
                </div>
                {error && <p role="alert">{error}</p>}
                <div className="iv-actions">
                  {pending ? (
                    error && (
                      <button
                        type="button"
                        className="iv-primary"
                        disabled={busy}
                        onClick={() => void submit(pending)}
                      >
                        Retry next question
                      </button>
                    )
                  ) : unsentAudio ? (
                    <button
                      type="button"
                      className="iv-primary"
                      disabled={busy}
                      onClick={() => void finishAnswer(unsentAudio)}
                    >
                      Try transcribing again
                    </button>
                  ) : (
                    current && (
                      <InterviewRecorder
                        key={recorderKey}
                        autoStart
                        autoFinish={preferences.autoFinish}
                        readAloud={preferences.readAloud}
                        startDelay={turns.length === 0 ? 450 : 0}
                        questionText={current.spoken}
                        disabled={busy}
                        onStatusChange={setVoiceStatus}
                        onLevelChange={setVoiceLevel}
                        onElapsedChange={setElapsedSeconds}
                        onHint={setHint}
                        onLiveFile={transcribePreview}
                        onLiveTranscript={(settled, changing) =>
                          setLive({ settled, changing })
                        }
                        onLiveError={() => setLiveUnavailable(true)}
                        finishRequested={finishRequested}
                        onAbort={() => {
                          if (endingRef.current)
                            void endEarly(
                              null,
                              "The answer in progress could not be recorded; earlier answers are available.",
                            );
                        }}
                        onRecording={() => {}}
                        onFile={(file) => void finishAnswer(file)}
                      />
                    )
                  )}
                  {current && !pending && !busy && !ending && (
                    <>
                      <button
                        type="button"
                        className="iv-secondary"
                        onClick={listenAgain}
                      >
                        {unsentAudio ? "Record again" : "Restart question"}
                      </button>
                      <button
                        type="button"
                        className="iv-secondary"
                        onClick={() => writeAnswer(liveText)}
                      >
                        Type instead
                      </button>
                    </>
                  )}
                </div>
              </>
            )}
            {draft && error && <p role="alert">{error}</p>}
          </div>
          <aside className="iv-side" aria-labelledby="conversation-title">
            <h2 id="conversation-title">Conversation</h2>
            <div
              className="iv-conversation"
              ref={conversation}
              tabIndex={0}
              role="group"
              aria-labelledby="conversation-title"
              onScroll={(event) => {
                const panel = event.currentTarget;
                setFollow(
                  panel.scrollHeight - panel.scrollTop - panel.clientHeight <
                    48,
                );
              }}
            >
              {turns.map((turn, index) => (
                <article key={index}>
                  <span>{STAGE_LABELS[turn.stage]}</span>
                  <p>{turn.question}</p>
                  <p className="iv-said">{turn.answer}</p>
                </article>
              ))}
              {turns.length === 0 && (
                <p className="iv-placeholder">
                  Your finished answers will appear here.
                </p>
              )}
            </div>
            <p className="iv-note">
              Answers are saved as you go. You can correct the wording at the
              end, before you ask for feedback.
            </p>
          </aside>
        </div>
      </div>
      {asking === "end" && (
        <ConfirmDialog
          title="End this interview?"
          description="Your answers so far will be saved and you will go to your results. You cannot continue this interview afterwards."
          confirmLabel="End and view results"
          onCancel={() => setAsking(null)}
          onConfirm={endInterview}
        />
      )}
      {asking === "leave" && (
        <ConfirmDialog
          title="Leave for now?"
          description="Finished answers are saved and you can continue later. The answer you are giving now will be lost."
          confirmLabel="Leave interview"
          onCancel={() => setAsking(null)}
          onConfirm={onClose}
        />
      )}
    </section>
  );
}
