import { ApiError } from "../api/client";
import type { StructuredQuestion } from "../api/interview";
import { MAX_CUSTOM_QUESTIONS } from "./interviewRounds";

const MAX_HINTS_LENGTH = 500;

export function formatQuestion(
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

/** One question per line. Lines too short to be a question are ignored. */
export const questionLines = (text: string): string[] =>
  text
    .split("\n")
    .map((line) => line.trim().slice(0, 270))
    .filter((line) => line.length >= 5)
    .slice(0, MAX_CUSTOM_QUESTIONS);

export function formatDuration(seconds: number): string {
  const mins = Math.floor(seconds / 60);
  const secs = String(seconds % 60).padStart(2, "0");
  return `${mins}:${secs}`;
}

export function interviewProblem(error: unknown): string {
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

/** Terms the speech model should expect, most important first, never cut in half. */
export function joinTerms(terms: string[]): string {
  let joined = "";
  for (const term of new Set(terms.map((item) => item.trim()))) {
    const longer = joined ? `${joined}, ${term}` : term;
    if (term && longer.length <= MAX_HINTS_LENGTH) joined = longer;
  }
  return joined;
}
