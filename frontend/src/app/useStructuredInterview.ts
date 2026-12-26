import { useEffect, useRef, useState } from "react";
import { ApiError } from "../api/client";
import { getPracticePlan, type PlannedSkill } from "../api/coaching";
import {
  checkInterviewSpeech,
  createInterviewSession,
  finishInterviewSession,
  getStructuredContext,
  listInterviewSessions,
  retryTemporary,
  submitInterviewAnswer,
  transcribeInterview,
  type InterviewContext,
  type InterviewSession,
  type InterviewType,
  type StructuredQuestion,
  type StructuredTurn,
} from "../api/interview";
import type { ListeningHint, VoiceStatus } from "./InterviewRecorder";
import type { InterviewPreferences, SpeechState } from "./InterviewSetup";
import {
  formatQuestion,
  interviewProblem,
  joinTerms,
  questionLines,
} from "./interviewWording";
import { NO_WORDS } from "./studio/liveWords";

export const MAX_ANSWER_LENGTH = 4000;

type Question = StructuredQuestion & { spoken: string };
type Draft = { text: string; title: string };

/** One structured interview, from setup to results. The server keeps the saved answers. */
export function useStructuredInterview(
  token: string,
  displayName: string,
  initialSkill = "",
  initialType: InterviewType = "full",
  initialQuestions: string[] = [],
) {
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
  const [skills, setSkills] = useState<PlannedSkill[]>([]);
  const [chosenSkill, setChosenSkill] = useState(initialSkill);
  // Without a choice, practise what the plan puts first.
  const skillId =
    skills.find((item) => item.skill_id === chosenSkill)?.skill_id ??
    skills[0]?.skill_id ??
    "";
  const [type, setType] = useState(initialType);
  const [liveType, setLiveType] = useState(initialType);
  const [ownQuestions, setOwnQuestions] = useState(initialQuestions.join("\n"));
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
  const [live, setLive] = useState(NO_WORDS);
  const [liveUnavailable, setLiveUnavailable] = useState(false);
  const [hint, setHint] = useState<ListeningHint>(null);
  const [elapsedSeconds, setElapsedSeconds] = useState(0);
  const [voiceLevel, setVoiceLevel] = useState(0);
  const [reflection, setReflection] = useState<StructuredTurn[] | null>(null);
  const [finishRequested, setFinishRequested] = useState(0);
  const [ending, setEnding] = useState(false);
  const [saveNotice, setSaveNotice] = useState("");
  const [resultsId, setResultsId] = useState("");
  const sessionId = useRef("");
  const endingRef = useRef(false);
  const epoch = useRef(0);
  const running = useRef(false);
  const typing = preferences.typing || speech === "unavailable";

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
          if (active) setError(interviewProblem(failure));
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

  const settingUp = !started && !reflection;
  useEffect(() => {
    if (!settingUp) return;
    let active = true;
    // Loaded again after each interview, because its result can change the order.
    getPracticePlan(token).then(
      (plan) => {
        if (active) setSkills(plan.items);
      },
      () => {}, // The server chooses a skill when the plan is not available.
    );
    return () => {
      active = false;
    };
  }, [token, settingUp]);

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
    setLive(NO_WORDS);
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
      setLiveType(session.interview_type ?? "full");
      await show(session, run, resumed);
    } catch (failure) {
      if (run === epoch.current) {
        running.current = false;
        setStarted(false);
        setError(interviewProblem(failure));
      }
    } finally {
      if (run === epoch.current) setBusy(false);
    }
  }

  function start() {
    if (context && confirmed)
      void open(() =>
        createInterviewSession(token, context, finalRound, {
          type,
          ...(type === "custom"
            ? { questions: questionLines(ownQuestions) }
            : type === "full" || type === "technical"
              ? { skillId }
              : {}),
        }),
      );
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
      else setError(interviewProblem(failure));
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
          ? interviewProblem(failure)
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

  function speechHints(final = false): string {
    return joinTerms([
      ...speechTerms.split(","),
      displayName,
      ...(context?.confirmed_skills ?? []),
      // Short live pieces are easily swayed, so they only get the person's own words.
      ...(final ? (context?.role_skills ?? []) : []),
    ]);
  }

  function endInterview() {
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

  return {
    setup: {
      context,
      loading,
      error,
      busy,
      speech,
      resumable,
      finalRound,
      onFinalRound: setFinalRound,
      skills,
      skillId,
      onSkill: setChosenSkill,
      type,
      onType: setType,
      ownQuestions,
      onOwnQuestions: setOwnQuestions,
      speechTerms,
      onSpeechTerms: setSpeechTerms,
      confirmed,
      onConfirmed: setConfirmed,
      preferences,
      onPreferences: setPreferences,
      onStart: start,
      onResume: resume,
    },
    live: {
      type: liveType,
      roleName,
      current,
      turns,
      pending,
      draft,
      unsentAudio,
      busy,
      busyText,
      ending,
      error,
      preferences,
      canRecord: speech !== "unavailable",
      voiceStatus,
      voiceLevel,
      words: live,
      wordsUnavailable: liveUnavailable,
      hint,
      elapsedSeconds,
      listenAgain,
      writeAnswer,
      editDraft: (text: string) =>
        setDraft((value) => value && { ...value, text }),
      submitDraft: () => {
        const answer = answerWith(draft?.text ?? "");
        if (answer && !busy) void submit(answer);
      },
      retrySubmit: () => pending && void submit(pending),
      retryTranscription: () => unsentAudio && void finishAnswer(unsentAudio),
      end: endInterview,
      recorder: {
        key: recorderKey,
        finishRequested,
        onStatusChange: setVoiceStatus,
        onLevelChange: setVoiceLevel,
        onElapsedChange: setElapsedSeconds,
        onHint: setHint,
        onLiveFile: transcribePreview,
        onLiveTranscript: (settled: string, changing: string) =>
          setLive({ settled, changing }),
        onLiveError: () => setLiveUnavailable(true),
        onAbort: () => {
          if (endingRef.current)
            void endEarly(
              null,
              "The answer in progress could not be recorded; earlier answers are available.",
            );
        },
        onFile: (file: File) => void finishAnswer(file),
      },
    },
    started,
    results: reflection && {
      sessionId: resultsId,
      turns: reflection,
      notice: saveNotice,
      roleName,
      clearNotice: () => setSaveNotice(""),
      close: () => {
        setReflection(null);
        setCurrent(null);
        setTurns([]);
        setPending(null);
        setDraft(null);
        setError("");
      },
    },
  };
}

export type LiveInterviewState = ReturnType<
  typeof useStructuredInterview
>["live"];
