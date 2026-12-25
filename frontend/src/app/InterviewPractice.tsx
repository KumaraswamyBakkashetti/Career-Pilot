import { useEffect, useRef, useState, type CSSProperties } from "react";
import { ApiError } from "../api/client";
import {
  InterviewRecorder,
  type ListeningHint,
  type VoiceStatus,
} from "./InterviewRecorder";
import {
  InterviewReflection,
  type ReflectionTurn,
} from "./InterviewReflection";
import { ReferenceFeedback } from "./ReferenceFeedback";
import { CloseIcon, MicIcon, SparkleIcon } from "./ui/Icons";
import "./interview-studio.css";
import "./structured-interview.css";
import "./interview-results.css";
import {
  evaluateInterview,
  getInterviewQuestions,
  getFollowUp,
  transcribeInterview,
  type InterviewFeedback,
  type InterviewQuestion,
} from "../api/interview";

function message(error: unknown): string {
  if (error instanceof ApiError) {
    if (error.code === "INTERVIEW_INVALID_AUDIO")
      return "Use a valid uncompressed PCM WAV recording, up to 120 seconds.";
    if (error.code === "INTERVIEW_AUDIO_TOO_LARGE")
      return "The recording must be 20 MiB or smaller.";
    if (error.code === "INTERVIEW_BUSY")
      return "The local model is busy. Try again shortly.";
    if (error.code === "INTERVIEW_UNAVAILABLE")
      return "The local interview models are unavailable. Check the interview setup instructions.";
    if (error.code === "INTERVIEW_LLM_UNAVAILABLE")
      return "The local language model is unavailable. Start Ollama and download qwen2.5:1.5b as described in the setup guide.";
    if (error.code === "INTERVIEW_LLM_INVALID_OUTPUT")
      return "The language model returned an unusable question. Please try again.";
    if (error.code === "AUTHENTICATION_REQUIRED")
      return "Your session ended. Sign in, then try again.";
  }
  return "The interview request could not be completed. Check the backend and try again.";
}

export function InterviewPractice({
  token,
  onClose,
}: {
  token: string;
  onClose?: () => void;
}) {
  const [questions, setQuestions] = useState<InterviewQuestion[]>([]);
  const [question, setQuestion] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [transcript, setTranscript] = useState("");
  const [hasTranscript, setHasTranscript] = useState(false);
  const [reviewed, setReviewed] = useState(false);
  const [feedback, setFeedback] = useState<InterviewFeedback | null>(null);
  const [followUp, setFollowUp] = useState<string | null>(null);
  const [turns, setTurns] = useState<{ question: string; answer: string }[]>(
    [],
  );
  const [noMoreFollowUps, setNoMoreFollowUps] = useState(false);
  const [busy, setBusy] = useState(false);
  const [recording, setRecording] = useState(false);
  const [continuous, setContinuous] = useState(true);
  const [conversation, setConversation] = useState(false);
  const [autoStart, setAutoStart] = useState(false);
  const [recorderKey, setRecorderKey] = useState(0);
  const [error, setError] = useState("");
  const [voiceStatus, setVoiceStatus] = useState<VoiceStatus>("idle");
  const [live, setLive] = useState({ settled: "", changing: "" });
  const [hint, setHint] = useState<ListeningHint>(null);
  const [voiceLevel, setVoiceLevel] = useState(0);
  const [liveUnavailable, setLiveUnavailable] = useState(false);
  const [processingStep, setProcessingStep] = useState<
    "transcribing" | "thinking" | null
  >(null);
  const [reflectionTurns, setReflectionTurns] = useState<
    ReflectionTurn[] | null
  >(null);
  const upload = useRef<HTMLInputElement>(null);
  const reviewField = useRef<HTMLTextAreaElement>(null);
  const conversationId = useRef(0);
  const conversationActive = useRef(false);

  useEffect(
    () => () => {
      conversationActive.current = false;
      conversationId.current += 1;
    },
    [],
  );

  function selectFile(value: File | null) {
    setFile(value);
    setTranscript("");
    setHasTranscript(false);
    setLive({ settled: "", changing: "" });
    setHint(null);
    setLiveUnavailable(false);
    setReviewed(false);
    setFeedback(null);
    setError("");
  }

  async function transcribePreview(part: File): Promise<string | null> {
    try {
      const text = await transcribeInterview(token, part, "", "preview");
      setLiveUnavailable(false);
      return text;
    } catch {
      return null;
    }
  }

  useEffect(() => {
    let active = true;
    getInterviewQuestions(token).then(
      (items) => {
        if (active) {
          setQuestions(items);
          setQuestion(items[0]?.id ?? "");
        }
      },
      (failure: unknown) => {
        if (active) setError(message(failure));
      },
    );
    return () => {
      active = false;
    };
  }, [token]);

  async function transcribe(answer: File | null = file, autoId?: number) {
    if (!answer) return;
    setBusy(true);
    setProcessingStep("transcribing");
    setError("");
    setFeedback(null);
    setReviewed(false);
    setTranscript("");
    setHasTranscript(false);
    try {
      const text = await transcribeInterview(token, answer);
      if (
        autoId !== undefined &&
        (!conversationActive.current || autoId !== conversationId.current)
      )
        return;
      setTranscript(text);
      setHasTranscript(true);
      if (autoId !== undefined && conversationActive.current) {
        const currentQuestion =
          followUp ?? questions.find((item) => item.id === question)?.question;
        if (!text.trim() || text.length > 4000 || !currentQuestion) {
          conversationActive.current = false;
          setConversation(false);
          setError(
            "The transcript needs review before continuing. You can edit it and ask for a follow-up manually.",
          );
        } else if (turns.length >= 5) {
          endConversation();
          setNoMoreFollowUps(true);
          setReflectionTurns([
            ...turns,
            { question: currentQuestion, answer: text },
          ]);
        } else {
          setProcessingStep("thinking");
          const next = await getFollowUp(
            token,
            question,
            text,
            currentQuestion,
            turns,
            false,
          );
          if (!conversationActive.current || autoId !== conversationId.current)
            return;
          setTurns((values) => [
            ...values,
            { question: currentQuestion, answer: text },
          ]);
          setTranscript("");
          setHasTranscript(false);
          setFollowUp(next.question);
          setAutoStart(true);
          setRecorderKey((value) => value + 1);
        }
      }
    } catch (failure) {
      if (autoId !== undefined && autoId !== conversationId.current) return;
      conversationActive.current = false;
      setConversation(false);
      setError(message(failure));
    } finally {
      if (autoId === undefined || autoId === conversationId.current) {
        setBusy(false);
        setProcessingStep(null);
      }
    }
  }

  function endConversation() {
    conversationId.current += 1;
    conversationActive.current = false;
    setConversation(false);
    setAutoStart(false);
    setRecorderKey((value) => value + 1);
    setRecording(false);
    setBusy(false);
    setProcessingStep(null);
  }

  function reflectOnSession() {
    const result = [...turns];
    const currentQuestion =
      followUp ?? questions.find((item) => item.id === question)?.question;
    if (
      hasTranscript &&
      transcript.trim() &&
      currentQuestion &&
      !result.some(
        (turn) =>
          turn.question === currentQuestion && turn.answer === transcript,
      )
    ) {
      result.push({ question: currentQuestion, answer: transcript });
    }
    endConversation();
    setReflectionTurns(result);
  }

  async function evaluate() {
    if (followUp || !reviewed || !question || !transcript.trim()) return;
    setBusy(true);
    setError("");
    setFeedback(null);
    try {
      setFeedback(await evaluateInterview(token, question, transcript));
    } catch (failure) {
      setError(message(failure));
    } finally {
      setBusy(false);
    }
  }

  async function nextFollowUp() {
    if (!reviewed || !question || !transcript.trim()) return;
    const currentQuestion =
      followUp ?? questions.find((item) => item.id === question)?.question;
    if (!currentQuestion) return;
    setBusy(true);
    setError("");
    try {
      const next = await getFollowUp(
        token,
        question,
        transcript,
        currentQuestion,
        turns,
      );
      if (next.question) {
        setTurns((values) => [
          ...values,
          { question: currentQuestion, answer: transcript },
        ]);
        if (turns.length + 1 >= 5) setNoMoreFollowUps(true);
        setFollowUp(next.question);
        if (upload.current) upload.current.value = "";
        selectFile(null);
      } else setNoMoreFollowUps(true);
    } catch (failure) {
      setError(message(failure));
    } finally {
      setBusy(false);
    }
  }

  function resetInterview() {
    endConversation();
    setFollowUp(null);
    setTurns([]);
    setNoMoreFollowUps(false);
    if (upload.current) upload.current.value = "";
    selectFile(null);
  }

  const currentQuestion =
    followUp ?? questions.find((item) => item.id === question)?.question;
  const phase =
    processingStep === "thinking"
      ? "Preparing your follow-up"
      : processingStep === "transcribing"
        ? "Transcribing your answer"
        : voiceStatus === "speaking"
          ? "Asking your question"
          : voiceStatus === "requesting"
            ? "Waiting for microphone"
            : voiceStatus === "recording"
              ? "Listening"
              : voiceStatus === "processing"
                ? "Preparing your recording"
                : "Ready when you are";

  if (reflectionTurns) {
    return (
      <InterviewReflection
        token={token}
        practice={{
          questionId: question,
          openingQuestion:
            questions.find((item) => item.id === question)?.question ?? "",
        }}
        backLabel="Back to practice"
        initialTurns={reflectionTurns}
        onClose={onClose}
        onBack={(values) => {
          setTurns(values);
          setTranscript("");
          setHasTranscript(false);
          setReviewed(false);
          setFeedback(null);
          setReflectionTurns(null);
        }}
      />
    );
  }

  const listening = voiceStatus === "recording";
  const reviewing = hasTranscript && !busy && !conversation;
  const locked = busy || recording || conversation;
  const mood = processingStep ? "thinking" : voiceStatus;
  const hasLiveText = !!(live.settled || live.changing);

  return (
    <section
      className="voice-studio structured-interview"
      aria-labelledby="interview-title"
    >
      <div className="iv-page iv-live">
        <header className="iv-header">
          <div>
            <strong>Question practice</strong>
            <span>
              {turns.length} of 5 {turns.length === 1 ? "answer" : "answers"}
            </span>
          </div>
          {conversation ? (
            <button
              type="button"
              className="iv-secondary iv-end"
              onClick={reflectOnSession}
            >
              End conversation
            </button>
          ) : (
            (turns.length > 0 || hasTranscript) && (
              <button
                type="button"
                className="iv-secondary iv-end"
                disabled={busy || recording}
                onClick={reflectOnSession}
              >
                View results
              </button>
            )
          )}
          {onClose && (
            <button
              type="button"
              className="iv-icon-button"
              onClick={onClose}
              aria-label="Close interview studio"
            >
              <CloseIcon size={20} />
            </button>
          )}
        </header>
        <div className="iv-body">
          <div
            className={`iv-stage voice-${mood}`}
            style={{ "--voice-level": voiceLevel } as CSSProperties}
          >
            <div className="iv-choice">
              <label>
                Question
                <select
                  value={question}
                  disabled={locked || !questions.length}
                  onChange={(event) => {
                    setQuestion(event.target.value);
                    resetInterview();
                  }}
                >
                  {questions.map((item) => (
                    <option key={item.id} value={item.id}>
                      {item.domain}: {item.question}
                    </option>
                  ))}
                </select>
              </label>
              <label className="iv-toggle">
                <input
                  type="checkbox"
                  checked={continuous}
                  disabled={locked}
                  onChange={(event) => setContinuous(event.target.checked)}
                />
                Continue with follow-up questions
              </label>
            </div>
            <div className="iv-interviewer">
              <div className="iv-orb" aria-hidden="true">
                <span />
                <i>
                  <SparkleIcon size={24} />
                </i>
              </div>
              <p className="iv-phase" role="status">
                {listening && <MicIcon size={14} />}
                {phase}
              </p>
            </div>
            <h1
              key={currentQuestion}
              id="interview-title"
              className="iv-question"
            >
              {currentQuestion ?? "Choose a question to begin."}
            </h1>
            {reviewing ? (
              <div className="iv-answer iv-draft">
                <label htmlFor="practice-answer">
                  Review and correct the transcript
                </label>
                <textarea
                  id="practice-answer"
                  ref={reviewField}
                  value={transcript}
                  maxLength={20000}
                  onChange={(event) => {
                    setTranscript(event.target.value);
                    setReviewed(false);
                    setFeedback(null);
                  }}
                />
                <label className="iv-toggle">
                  <input
                    type="checkbox"
                    checked={reviewed}
                    onChange={(event) => setReviewed(event.target.checked)}
                  />
                  I reviewed and corrected the transcript.
                </label>
                <div className="iv-actions">
                  <button
                    type="button"
                    className="iv-primary"
                    disabled={
                      !reviewed ||
                      !transcript.trim() ||
                      transcript.length > 4000 ||
                      noMoreFollowUps
                    }
                    onClick={() => void nextFollowUp()}
                  >
                    Ask a follow-up question
                  </button>
                  {!followUp && (
                    <button
                      type="button"
                      className="iv-secondary"
                      disabled={!reviewed || !transcript.trim()}
                      onClick={() => void evaluate()}
                    >
                      Compare with reference
                    </button>
                  )}
                </div>
                {(followUp || noMoreFollowUps || transcript.length > 4000) && (
                  <p className="iv-note">
                    {transcript.length > 4000
                      ? "Shorten the answer to 4,000 characters to ask for a follow-up."
                      : noMoreFollowUps
                        ? "No more follow-ups are available for this question."
                        : "Follow-up answers are not compared with the original reference."}
                  </p>
                )}
              </div>
            ) : (
              <div
                className={`iv-answer${listening ? " active" : ""}`}
                data-testid="live-transcript"
              >
                <div className="iv-answer-head">
                  <span>Live transcript</span>
                </div>
                <div className="iv-words">
                  {transcript ? (
                    <p>{transcript}</p>
                  ) : hasLiveText ? (
                    <p>
                      {live.settled}{" "}
                      <span className="iv-changing">{live.changing}</span>
                    </p>
                  ) : (
                    <p className="iv-placeholder">
                      {!listening
                        ? "Your words will appear here as you speak."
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
                    "We can't hear you yet. Check that the right microphone is on."}
                </div>
              </div>
            )}
            {error && <p role="alert">{error}</p>}
            <div className={`iv-actions${reviewing ? " iv-again" : ""}`}>
              <InterviewRecorder
                key={recorderKey}
                autoStart={autoStart}
                startLabel={
                  reviewing ? "Record again" : "Start voice interview"
                }
                onStatusChange={setVoiceStatus}
                onLevelChange={setVoiceLevel}
                onHint={setHint}
                onLiveFile={transcribePreview}
                onLiveTranscript={(settled, changing) =>
                  setLive({ settled, changing })
                }
                onLiveError={() => setLiveUnavailable(true)}
                onAbort={() => {
                  if (conversationActive.current) {
                    conversationId.current += 1;
                    conversationActive.current = false;
                    setConversation(false);
                    setAutoStart(false);
                  }
                }}
                onSessionStart={() => {
                  if (continuous) {
                    conversationId.current += 1;
                    conversationActive.current = true;
                    setConversation(true);
                  }
                }}
                disabled={busy || !question}
                questionText={currentQuestion}
                onRecording={(active) => {
                  setRecording(active);
                  if (active) {
                    if (upload.current) upload.current.value = "";
                    selectFile(null);
                  }
                }}
                onFile={(value) => {
                  if (upload.current) upload.current.value = "";
                  selectFile(value);
                  void transcribe(
                    value,
                    conversationActive.current
                      ? conversationId.current
                      : undefined,
                  );
                }}
              />
              {followUp && !locked && (
                <button
                  type="button"
                  className="iv-secondary"
                  onClick={resetInterview}
                >
                  Start over
                </button>
              )}
            </div>
            {feedback && (
              <div className="iv-card">
                <ReferenceFeedback feedback={feedback} />
              </div>
            )}
            <details className="iv-card iv-details">
              <summary>Use a recording instead</summary>
              <label className="iv-field">
                Answer recording (PCM WAV, up to 120 seconds and 20 MiB)
                <input
                  type="file"
                  ref={upload}
                  accept=".wav,audio/wav,audio/x-wav"
                  disabled={locked}
                  onChange={(event) =>
                    selectFile(event.target.files?.[0] ?? null)
                  }
                />
              </label>
              <button
                type="button"
                className="iv-secondary"
                disabled={locked || !file || !question}
                onClick={() => void transcribe()}
              >
                {busy ? "Processing…" : "Transcribe answer"}
              </button>
            </details>
          </div>
          <aside className="iv-side" aria-labelledby="practice-conversation">
            <h2 id="practice-conversation">Conversation</h2>
            <div
              className="iv-conversation"
              tabIndex={0}
              role="group"
              aria-labelledby="practice-conversation"
            >
              {turns.map((turn, index) => (
                <article key={index}>
                  <span>{index === 0 ? "Opening question" : "Follow-up"}</span>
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
              Automatic follow-ups use your answer before you correct it.
              Practice is not saved to your history.
              {conversation &&
                " Ending now discards an answer still being recorded."}
            </p>
          </aside>
        </div>
      </div>
    </section>
  );
}
