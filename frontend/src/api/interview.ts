import { ApiClient, ApiError } from "./client";

const client = new ApiClient(undefined, 200_000);
const FEEDBACK_POLL_MS = 1500;
const FEEDBACK_WAIT_MS = 10 * 60_000;

export type InterviewQuestion = {
  id: string;
  question: string;
  domain: string;
};
export type InterviewFeedback = {
  question: string;
  reference: string;
  semantic_similarity: number;
  concept_keyword_groups: { aliases: string[]; matched: boolean }[];
  warning: string;
};

export type InterviewContext = {
  role_id: string;
  role_name: string;
  resume_id: string;
  resume_name: string;
  project_excerpt: string;
  confirmed_skills: string[];
  role_skills: string[];
};
export type InterviewType =
  "full" | "technical" | "behavioral" | "hr" | "custom";
type PeopleRound =
  | "teamwork"
  | "challenge"
  | "leadership"
  | "motivation"
  | "strengths"
  | "goals";
export type StructuredStage =
  | PeopleRound
  | `${PeopleRound}_followup`
  | `custom_${1 | 2 | 3 | 4 | 5}`
  | "introduction"
  | "introduction_followup"
  | "project"
  | "project_followup"
  | "technical"
  | "technical_followup"
  | "final"
  | "final_followup";
export type StructuredTurn = {
  stage: StructuredStage;
  question: string;
  answer: string;
  /** Set when the question tested one skill, so its result counts as evidence. */
  skill_name?: string | null;
};
export type StructuredQuestion = {
  stage: StructuredStage;
  question: string;
  round_index: number;
  total_rounds: number;
  round_title: string;
  focus: string | null;
};
export type PracticeReadiness = {
  overall_score: number | null;
  overall_percent: number | null;
  level: string;
  summary: string;
  rounds_completed: number;
  total_rounds: number;
  strengths: string[];
  focus_areas: string[];
};

export type StructuredFeedback = {
  categories: {
    key: string;
    label: string;
    basis: string;
    score: number | null;
    evidence: string;
    recommendation: string;
    /** Missing in results saved before checklists were added. */
    checks?: { label: string; met: boolean }[];
  }[];
  readiness?: PracticeReadiness;
  role?: string;
  model: string;
};

export type SessionFeedback = {
  status: "queued" | "ready" | "failed";
  result: StructuredFeedback | null;
  error: string | null;
};
export type InterviewSession = {
  session_id: string;
  /** Missing only in responses from servers without interview types. */
  interview_type?: InterviewType;
  role_name: string;
  status: "in_progress" | "completed" | "ended_early";
  turns: StructuredTurn[];
  current?: StructuredQuestion | null;
  feedback?: SessionFeedback | null;
  created_at: string;
  updated_at: string;
};

const sessionPath = (id: string) =>
  `/api/v1/interview/sessions/${encodeURIComponent(id)}`;

async function sendSession(
  method: "POST" | "PUT",
  path: string,
  token: string,
  body: unknown,
  status = 200,
): Promise<InterviewSession> {
  return (
    await client.send(
      method,
      path,
      JSON.stringify(body),
      token,
      undefined,
      [status],
      "application/json",
    )
  ).body as InterviewSession;
}

export function createInterviewSession(
  token: string,
  context: InterviewContext,
  finalRound: "dsa" | "ai",
  options: {
    type?: InterviewType;
    skillId?: string;
    questions?: string[];
  } = {},
): Promise<InterviewSession> {
  return sendSession(
    "POST",
    "/api/v1/interview/sessions",
    token,
    {
      role_id: context.role_id,
      resume_id: context.resume_id,
      final_round: finalRound,
      interview_type: options.type ?? "full",
      ...(options.skillId ? { skill_id: options.skillId } : {}),
      ...(options.questions?.length
        ? { custom_questions: options.questions }
        : {}),
    },
    201,
  );
}

/** Safe to repeat: the server recognises an answer it has already saved. */
export function submitInterviewAnswer(
  token: string,
  id: string,
  turnIndex: number,
  answer: string,
): Promise<InterviewSession> {
  return sendSession("POST", `${sessionPath(id)}/answers`, token, {
    turn_index: turnIndex,
    answer,
  });
}

export function finishInterviewSession(
  token: string,
  id: string,
  lastAnswer?: { turn_index: number; answer: string },
): Promise<InterviewSession> {
  return sendSession(
    "POST",
    `${sessionPath(id)}/finish`,
    token,
    lastAnswer ?? {},
  );
}

export function correctInterviewTranscript(
  token: string,
  id: string,
  answers: string[],
): Promise<InterviewSession> {
  return sendSession("PUT", `${sessionPath(id)}/transcript`, token, {
    answers,
  });
}

/** Feedback runs in the background on the server, so leaving the page is safe. */
export async function getStructuredFeedback(
  token: string,
  id: string,
  regenerate = false,
  signal?: AbortSignal,
): Promise<StructuredFeedback> {
  let session = await sendSession(
    "POST",
    `${sessionPath(id)}/feedback`,
    token,
    { confirmed_reviewed: true, regenerate },
    202,
  );
  const deadline = Date.now() + FEEDBACK_WAIT_MS;
  while (session.feedback?.status === "queued") {
    if (Date.now() > deadline)
      throw new ApiError("TIMEOUT", "Feedback is taking longer than expected.");
    await new Promise((resolve) => setTimeout(resolve, FEEDBACK_POLL_MS));
    if (signal?.aborted)
      throw new ApiError("CANCELLED", "The request was cancelled.");
    session = (await client.send("GET", sessionPath(id), undefined, token))
      .body as InterviewSession;
  }
  if (session.feedback?.status === "ready" && session.feedback.result)
    return session.feedback.result;
  throw new ApiError(
    session.feedback?.error ?? "INTERVIEW_STATE_CHANGED",
    "Feedback could not be generated.",
  );
}
export async function listInterviewSessions(
  token: string,
): Promise<InterviewSession[]> {
  return (
    await client.send("GET", "/api/v1/interview/sessions", undefined, token)
  ).body as InterviewSession[];
}
export async function deleteInterviewSession(
  token: string,
  id: string,
): Promise<void> {
  await client.send(
    "DELETE",
    `/api/v1/interview/sessions/${encodeURIComponent(id)}`,
    undefined,
    token,
    undefined,
    [200],
  );
}

export async function getStructuredContext(
  token: string,
): Promise<InterviewContext> {
  return (
    await client.send(
      "GET",
      "/api/v1/interview/structured/context",
      undefined,
      token,
    )
  ).body as InterviewContext;
}

export async function getInterviewQuestions(
  token: string,
): Promise<InterviewQuestion[]> {
  return (
    await client.send("GET", "/api/v1/interview/questions", undefined, token)
  ).body as InterviewQuestion[];
}

/** Loads the speech model early, and fails if spoken answers cannot be transcribed. */
export async function checkInterviewSpeech(token: string): Promise<void> {
  await client.send("GET", "/api/v1/interview/speech", undefined, token);
}

const TEMPORARY = new Set(["INTERVIEW_BUSY", "NETWORK_ERROR"]);

/** Repeat a request that is safe to send twice when the failure looks temporary. */
export async function retryTemporary<T>(
  request: () => Promise<T>,
  delays: readonly number[] = [1000, 3000],
): Promise<T> {
  for (const delay of delays) {
    try {
      return await request();
    } catch (failure) {
      if (!(failure instanceof ApiError && TEMPORARY.has(failure.code)))
        throw failure;
      await new Promise((resolve) => setTimeout(resolve, delay));
    }
  }
  return request();
}

export async function transcribeInterview(
  token: string,
  file: File,
  hints = "",
  mode?: "final" | "preview",
): Promise<string> {
  const form = new FormData();
  form.append("file", file);
  if (hints) form.append("hints", hints.slice(0, 500));
  if (mode === "preview") form.append("mode", "preview");
  const response = await client.send(
    "POST",
    "/api/v1/interview/transcribe",
    form,
    token,
  );
  return (response.body as { transcript: string }).transcript;
}

export async function evaluateInterview(
  token: string,
  questionId: string,
  transcript: string,
): Promise<InterviewFeedback> {
  const body = JSON.stringify({
    question_id: questionId,
    transcript,
    confirmed_reviewed: true,
  });
  return (
    await client.send(
      "POST",
      "/api/v1/interview/evaluate",
      body,
      token,
      undefined,
      [200],
      "application/json",
    )
  ).body as InterviewFeedback;
}

export async function getFollowUp(
  token: string,
  questionId: string,
  transcript: string,
  currentQuestion: string,
  history: { question: string; answer: string }[],
  reviewed = true,
): Promise<{ question: string; model: string }> {
  const body = JSON.stringify({
    question_id: questionId,
    transcript,
    confirmed_reviewed: reviewed,
    current_question: currentQuestion,
    history,
  });
  return (
    await client.send(
      "POST",
      "/api/v1/interview/follow-up",
      body,
      token,
      undefined,
      [200],
      "application/json",
    )
  ).body as { question: string; model: string };
}
