import { useEffect, useRef, useState } from "react";
import { ApiError } from "../api/client";
import { InterviewRecorder, type VoiceStatus } from "./InterviewRecorder";
import {
  InterviewReflection,
  type ReflectionTurn,
} from "./InterviewReflection";
import "./interview-studio.css";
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
      return "Your session has expired. Sign in again.";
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
  const [liveTranscript, setLiveTranscript] = useState("");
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
    setLiveTranscript("");
    setLiveUnavailable(false);
    setReviewed(false);
    setFeedback(null);
    setError("");
  }

  async function updateLiveTranscript(previewFile: File): Promise<string> {
    try {
      const text = await transcribeInterview(token, previewFile, "", "preview");
      if (text) setLiveTranscript(text);
      setLiveUnavailable(false);
      return text;
    } catch (failure) {
      if (!(failure instanceof ApiError && failure.code === "INTERVIEW_BUSY")) {
        setLiveUnavailable(true);
      }
      return "";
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
              ? "Listening to your answer"
              : voiceStatus === "processing"
                ? "Preparing your recording"
                : "Ready when you are";

  if (reflectionTurns) {
    return (
      <InterviewReflection
        token={token}
        questionId={question}
        openingQuestion={
          questions.find((item) => item.id === question)?.question ?? ""
        }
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

  return (
    <section className="voice-studio" aria-labelledby="interview-title">
      <aside className="studio-nav">
        <div className="studio-brand">
          <span aria-hidden="true">✦</span> CareerPilot
        </div>
        <div className="studio-nav-caption">YOUR PRACTICE SPACE</div>
        {onClose && (
          <button type="button" className="studio-back" onClick={onClose}>
            ← Back to workspace
          </button>
        )}
        <div className="studio-nav-active">
          <span aria-hidden="true">◉</span> Voice interview
        </div>
        <div className="studio-nav-note">
          <span>✳</span>
          <strong>Make room to grow.</strong>
          <p>Practice out loud. Learn with every answer.</p>
        </div>
      </aside>
      <div className="studio-content">
        <header className="studio-header">
          <div>
            <span className="studio-dot" /> INTERVIEW PRACTICE{" "}
            <span className="studio-header-separator">/</span> RESEARCH PREVIEW
          </div>
          {onClose && (
            <button
              type="button"
              onClick={onClose}
              aria-label="Close interview studio"
            >
              ×
            </button>
          )}
        </header>
        <div className="studio-layout">
          <div className="studio-main">
            <div className="studio-intro">
              <div>
                <p className="studio-kicker">YOUR SPACE TO PRACTICE</p>
                <h2 id="interview-title">
                  The interview studio<span>.</span>
                </h2>
                <p>A little practice can change the whole conversation.</p>
              </div>
              <span className="studio-session-tag">✦ &nbsp; VOICE SESSION</span>
            </div>
            <div className="studio-stage">
              <div className="studio-stage-top">
                <span>✳ &nbsp; CAREERPILOT INTERVIEWER</span>
                <span className="studio-stage-index">
                  {followUp ? "FOLLOW-UP QUESTION" : "OPENING QUESTION"}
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
                {followUp
                  ? "LET’S GO A LITTLE DEEPER"
                  : "LET’S BEGIN WITH A QUESTION"}
              </p>
              <h3 className="studio-question">
                {currentQuestion ?? "Choose a question to begin."}
              </h3>
              <div className="studio-wave" aria-hidden="true">
                {Array.from({ length: 36 }, (_, i) => (
                  <i
                    key={i}
                    style={{ height: `${8 + ((i * 17 + 9) % 30)}px` }}
                  />
                ))}
              </div>
              <div className="studio-state" role="status">
                <span className="studio-state-dot" />
                {phase}
              </div>
            </div>
            <div className="studio-controls">
              <label>
                Interview question
                <select
                  value={question}
                  disabled={
                    busy || recording || conversation || !questions.length
                  }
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
              <label className="interview-confirm studio-continue">
                <input
                  type="checkbox"
                  checked={continuous}
                  disabled={busy || recording || conversation}
                  onChange={(event) => setContinuous(event.target.checked)}
                />{" "}
                Automatically continue with follow-up questions
              </label>
              {conversation && (
                <button type="button" onClick={reflectOnSession}>
                  End conversation
                </button>
              )}
              <InterviewRecorder
                key={recorderKey}
                autoStart={autoStart}
                onStatusChange={setVoiceStatus}
                onLiveFile={updateLiveTranscript}
                onLiveTranscript={setLiveTranscript}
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
                questionText={
                  followUp ??
                  questions.find((item) => item.id === question)?.question
                }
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
            </div>
            <p className="studio-privacy">
              ✧ &nbsp; Automatic follow-ups use unreviewed transcripts and your
              local model. Review before scoring.
              {conversation &&
                " Ending while an answer is recording or processing discards that unfinished answer."}
            </p>
            {!conversation && (turns.length > 0 || hasTranscript) && (
              <button
                type="button"
                className="studio-reflect-button"
                disabled={busy || recording}
                onClick={reflectOnSession}
              >
                View interview reflection ↗
              </button>
            )}
            <details className="studio-tools" open>
              <summary>
                Session setup &amp; answer review <span>⌄</span>
              </summary>
              <div className="studio-tools-inner">
                <label>
                  Answer recording (PCM WAV, up to 120 seconds and 20 MiB)
                  <input
                    type="file"
                    ref={upload}
                    accept=".wav,audio/wav,audio/x-wav"
                    disabled={busy || recording || conversation}
                    onChange={(event) => {
                      selectFile(event.target.files?.[0] ?? null);
                    }}
                  />
                </label>
                {file && <p>Selected answer: {file.name}</p>}
                <button
                  type="button"
                  disabled={
                    busy || recording || conversation || !file || !question
                  }
                  onClick={() => void transcribe()}
                >
                  {busy ? "Processing…" : "Transcribe answer"}
                </button>
                {hasTranscript && (
                  <div className="interview-review">
                    <label>
                      Review and correct the transcript
                      <textarea
                        ref={reviewField}
                        value={transcript}
                        maxLength={20000}
                        rows={5}
                        disabled={busy || conversation}
                        onChange={(event) => {
                          setTranscript(event.target.value);
                          setReviewed(false);
                          setFeedback(null);
                        }}
                      />
                    </label>
                    <label className="interview-confirm">
                      <input
                        type="checkbox"
                        checked={reviewed}
                        disabled={busy || conversation}
                        onChange={(event) => setReviewed(event.target.checked)}
                      />{" "}
                      I reviewed and corrected the transcript.
                    </label>
                    {!followUp && (
                      <button
                        type="button"
                        disabled={
                          busy ||
                          conversation ||
                          !reviewed ||
                          !transcript.trim()
                        }
                        onClick={evaluate}
                      >
                        {busy ? "Processing…" : "Get research feedback"}
                      </button>
                    )}
                    <button
                      type="button"
                      disabled={
                        busy ||
                        conversation ||
                        !reviewed ||
                        !transcript.trim() ||
                        transcript.length > 4000 ||
                        noMoreFollowUps
                      }
                      onClick={() => void nextFollowUp()}
                    >
                      Ask a follow-up question
                    </button>
                    {followUp && (
                      <p>
                        Follow-up answers are not scored against the original
                        question.
                      </p>
                    )}
                    {transcript.length > 4000 && (
                      <p>
                        Shorten the reviewed answer to 4,000 characters to
                        request a follow-up.
                      </p>
                    )}
                    {noMoreFollowUps && (
                      <p>No more follow-ups are available for this question.</p>
                    )}
                  </div>
                )}
                {feedback && (
                  <div className="interview-feedback" role="status">
                    <h4>Research feedback</h4>
                    <p>
                      MiniLM similarity:{" "}
                      <strong>{feedback.semantic_similarity.toFixed(3)}</strong>
                    </p>
                    <p>Reference answer: {feedback.reference}</p>
                    <p>
                      Keyword groups found:{" "}
                      {
                        feedback.concept_keyword_groups.filter(
                          (group) => group.matched,
                        ).length
                      }{" "}
                      of {feedback.concept_keyword_groups.length}
                    </p>
                    <ul>
                      {feedback.concept_keyword_groups.map((group, index) => (
                        <li key={index}>
                          {group.aliases.join(", ")}:{" "}
                          {group.matched ? "matched" : "not matched"}
                        </li>
                      ))}
                    </ul>
                    <p>{feedback.warning}</p>
                  </div>
                )}
                {error && <p role="alert">{error}</p>}
                {followUp && (
                  <button
                    type="button"
                    disabled={busy || recording}
                    onClick={resetInterview}
                  >
                    Start over
                  </button>
                )}
              </div>
            </details>
            <div className="studio-footer">
              <span>✦ &nbsp; A space to learn, not a test to pass.</span>
              <span>CAREERPILOT / PRACTICE</span>
            </div>
          </div>
          <aside className="studio-side" aria-label="Interview conversation">
            <div className="studio-side-heading">
              <div>
                <span className="studio-kicker">YOUR SESSION</span>
                <h3>Conversation</h3>
              </div>
              <span className="studio-side-icon">≋</span>
            </div>
            <div className="studio-session-info">
              <div>
                <span>SESSION TYPE</span>
                <strong>Voice interview</strong>
              </div>
              <div>
                <span>FOLLOW-UPS</span>
                <strong>{turns.length} / 5</strong>
              </div>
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
                : "Words appear in short updates while you speak and may change when finalized."}
            </p>
            <div className="studio-conversation">
              {turns.length === 0 &&
                !hasTranscript &&
                voiceStatus !== "recording" &&
                !liveTranscript && (
                  <div className="studio-empty">
                    <span>✧</span>
                    <strong>Your conversation starts here</strong>
                    <p>
                      Answer the first question and your transcript will appear
                      here.
                    </p>
                  </div>
                )}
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
                  <button
                    type="button"
                    className="studio-review-turn"
                    disabled={conversation || busy || recording}
                    onClick={() => {
                      setFollowUp(index === 0 ? null : turn.question);
                      setFile(null);
                      setTranscript(turn.answer);
                      setHasTranscript(true);
                      setReviewed(false);
                      setFeedback(null);
                      requestAnimationFrame(() => reviewField.current?.focus());
                    }}
                  >
                    Review this answer <span aria-hidden="true">↗</span>
                  </button>
                </div>
              ))}
              {voiceStatus === "recording" && (
                <div className="studio-turn">
                  <div className="studio-speaker studio-you">
                    <span>●</span> YOU
                  </div>
                  <p
                    className="studio-answer-bubble live-answer"
                    aria-live="polite"
                  >
                    {liveTranscript || "Listening for your answer…"}
                  </p>
                </div>
              )}
              {hasTranscript && transcript && !busy && (
                <div className="studio-turn">
                  <div className="studio-speaker studio-you">
                    <span>○</span> LATEST ANSWER
                  </div>
                  <p className="studio-answer-bubble">{transcript}</p>
                </div>
              )}
            </div>
            <div className="studio-side-foot">
              <span>◈</span>
              <div>
                <strong>Local practice</strong>
                <p>
                  Questions and transcripts are processed on this computer.
                  Session history is not saved.
                </p>
              </div>
            </div>
          </aside>
        </div>
      </div>
    </section>
  );
}
