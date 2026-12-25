import { useEffect, useRef, useState } from "react";
import { ApiError } from "../api/client";
import {
  evaluateInterview,
  getFollowUp,
  getInterviewQuestions,
  transcribeInterview,
  type InterviewFeedback,
  type InterviewQuestion,
} from "../api/interview";
import type { ListeningHint, VoiceStatus } from "./InterviewRecorder";
import type { ReflectionTurn } from "./InterviewReflection";
import { NO_WORDS } from "./studio/liveWords";

function practiceProblem(error: unknown): string {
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

/** Practice with one question and its follow-ups. Nothing here is saved on the server. */
export function useQuestionPractice(token: string) {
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
  const [uploadKey, setUploadKey] = useState(0);
  const [recorderKey, setRecorderKey] = useState(0);
  const [error, setError] = useState("");
  const [voiceStatus, setVoiceStatus] = useState<VoiceStatus>("idle");
  const [live, setLive] = useState(NO_WORDS);
  const [hint, setHint] = useState<ListeningHint>(null);
  const [voiceLevel, setVoiceLevel] = useState(0);
  const [liveUnavailable, setLiveUnavailable] = useState(false);
  const [processingStep, setProcessingStep] = useState<
    "transcribing" | "thinking" | null
  >(null);
  const [reflectionTurns, setReflectionTurns] = useState<
    ReflectionTurn[] | null
  >(null);
  const conversationId = useRef(0);
  const conversationActive = useRef(false);

  useEffect(
    () => () => {
      conversationActive.current = false;
      conversationId.current += 1;
    },
    [],
  );

  const opening = questions.find((item) => item.id === question)?.question;
  const currentQuestion = followUp ?? opening;

  function selectFile(value: File | null, chosenByHand = false) {
    // A file input cannot be cleared by value, so a new key replaces it.
    if (!chosenByHand) setUploadKey((key) => key + 1);
    setFile(value);
    setTranscript("");
    setHasTranscript(false);
    setLive(NO_WORDS);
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
        if (active) setError(practiceProblem(failure));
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
      setError(practiceProblem(failure));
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
      setError(practiceProblem(failure));
    } finally {
      setBusy(false);
    }
  }

  async function nextFollowUp() {
    if (!reviewed || !question || !transcript.trim()) return;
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
        selectFile(null);
      } else setNoMoreFollowUps(true);
    } catch (failure) {
      setError(practiceProblem(failure));
    } finally {
      setBusy(false);
    }
  }

  function resetInterview() {
    endConversation();
    setFollowUp(null);
    setTurns([]);
    setNoMoreFollowUps(false);
    selectFile(null);
  }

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

  const locked = busy || recording || conversation;
  return {
    questions,
    question,
    chooseQuestion: (id: string) => {
      setQuestion(id);
      resetInterview();
    },
    opening,
    currentQuestion,
    followUp,
    noMoreFollowUps,
    turns,
    file,
    uploadKey,
    chooseFile: (value: File | null) => selectFile(value, true),
    transcribeFile: () => void transcribe(),
    transcript,
    hasTranscript,
    editTranscript: (text: string) => {
      setTranscript(text);
      setReviewed(false);
      setFeedback(null);
    },
    reviewed,
    setReviewed,
    continuous,
    setContinuous,
    conversation,
    busy,
    recording,
    locked,
    reviewing: hasTranscript && !busy && !conversation,
    error,
    feedback,
    phase,
    mood: processingStep ? ("thinking" as const) : voiceStatus,
    listening: voiceStatus === "recording",
    voiceLevel,
    words: live,
    wordsUnavailable: liveUnavailable,
    hint,
    evaluate: () => void evaluate(),
    nextFollowUp: () => void nextFollowUp(),
    reset: resetInterview,
    showResults: reflectOnSession,
    results: reflectionTurns,
    leaveResults: (values: ReflectionTurn[]) => {
      setTurns(values);
      setTranscript("");
      setHasTranscript(false);
      setReviewed(false);
      setFeedback(null);
      setReflectionTurns(null);
    },
    recorder: {
      key: recorderKey,
      autoStart,
      onStatusChange: setVoiceStatus,
      onLevelChange: setVoiceLevel,
      onHint: setHint,
      onLiveFile: transcribePreview,
      onLiveTranscript: (settled: string, changing: string) =>
        setLive({ settled, changing }),
      onLiveError: () => setLiveUnavailable(true),
      onAbort: () => {
        if (!conversationActive.current) return;
        conversationId.current += 1;
        conversationActive.current = false;
        setConversation(false);
        setAutoStart(false);
      },
      onSessionStart: () => {
        if (!continuous) return;
        conversationId.current += 1;
        conversationActive.current = true;
        setConversation(true);
      },
      onRecording: (active: boolean) => {
        setRecording(active);
        if (active) selectFile(null);
      },
      onFile: (value: File) => {
        selectFile(value);
        void transcribe(
          value,
          conversationActive.current ? conversationId.current : undefined,
        );
      },
    },
  };
}

export type QuestionPractice = ReturnType<typeof useQuestionPractice>;
