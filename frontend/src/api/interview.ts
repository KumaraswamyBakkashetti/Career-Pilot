import { ApiClient } from "./client";

const client = new ApiClient(undefined, 200_000);
const feedbackClient = new ApiClient(undefined, 500_000);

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
export type StructuredStage =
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
};
export type StructuredNext = {
  done: boolean;
  stage: StructuredStage | null;
  question: string | null;
  round_index?: number | null;
  total_rounds?: number | null;
  round_title?: string | null;
  focus?: string | null;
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
  }[];
  readiness?: PracticeReadiness;
  role?: string;
  model: string;
};

export async function getStructuredFeedback(
  token: string,
  roleName: string,
  history: StructuredTurn[],
): Promise<StructuredFeedback> {
  return (
    await feedbackClient.send(
      "POST",
      "/api/v1/interview/structured/feedback",
      JSON.stringify({
        role_name: roleName,
        history,
        confirmed_reviewed: true,
      }),
      token,
      undefined,
      [200],
      "application/json",
    )
  ).body as StructuredFeedback;
}
export type InterviewSession = {
  session_id: string;
  role_name: string;
  status: "in_progress" | "completed" | "ended_early";
  turns: StructuredTurn[];
  created_at: string;
  updated_at: string;
};

export async function createInterviewSession(
  token: string,
  roleName: string,
): Promise<InterviewSession> {
  return (
    await client.send(
      "POST",
      "/api/v1/interview/sessions",
      JSON.stringify({ role_name: roleName }),
      token,
      undefined,
      [201],
      "application/json",
    )
  ).body as InterviewSession;
}
export async function saveInterviewSession(
  token: string,
  id: string,
  status: InterviewSession["status"],
  turns: StructuredTurn[],
): Promise<InterviewSession> {
  return (
    await client.send(
      "PUT",
      `/api/v1/interview/sessions/${encodeURIComponent(id)}`,
      JSON.stringify({ status, turns }),
      token,
      undefined,
      [200],
      "application/json",
    )
  ).body as InterviewSession;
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

export async function getStructuredNext(
  token: string,
  context: InterviewContext,
  finalRound: "dsa" | "ai",
  history: StructuredTurn[],
): Promise<StructuredNext> {
  const body = JSON.stringify({
    role_id: context.role_id,
    resume_id: context.resume_id,
    final_round: finalRound,
    history,
  });
  return (
    await client.send(
      "POST",
      "/api/v1/interview/structured/next",
      body,
      token,
      undefined,
      [200],
      "application/json",
    )
  ).body as StructuredNext;
}

export async function getInterviewQuestions(
  token: string,
): Promise<InterviewQuestion[]> {
  return (
    await client.send("GET", "/api/v1/interview/questions", undefined, token)
  ).body as InterviewQuestion[];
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
