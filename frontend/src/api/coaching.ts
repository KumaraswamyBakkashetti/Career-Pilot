import { ApiClient, apiClient } from "./client";
import type { InterviewType } from "./interview";

export type SkillState =
  "NOT_TESTED" | "NEEDS_PRACTICE" | "UNSETTLED" | "REFRESH" | "ANSWERED_WELL";
/** What the checklist found in one interview. Not a proficiency level. */
export type SkillObservation = {
  session_id: string;
  observed_at: string;
  met: number;
  total: number;
  missing: string[];
};
export type PlannedSkill = {
  skill_id: string;
  skill_name: string;
  importance: string;
  resume_status: string;
  state: SkillState;
  /** Newest first. */
  observations: SkillObservation[];
  resources: { name: string; url: string }[];
};
export type PracticePlan = {
  role_id: string;
  rule_version: string;
  /** Most useful to practise first. */
  items: PlannedSkill[];
};

export async function getPracticePlan(
  token: string,
  client: ApiClient = apiClient,
): Promise<PracticePlan> {
  return (await client.send("GET", "/api/v1/coaching/plan", undefined, token))
    .body as PracticePlan;
}

export type PractisedInterview = {
  session_id: string;
  interview_type: InterviewType;
  role_name: string;
  held_at: string;
  answers: number;
  /** The checklist estimate, or null when the interview was not scored. */
  percent: number | null;
  rounds: { key: string; label: string; score: number }[];
};
export type Activity = {
  kind: "INTERVIEW" | "RESUME" | "SKILL" | "BOOKMARK";
  subject: string;
  at: string;
};
export type Progress = {
  /** Newest first. */
  interviews: PractisedInterview[];
  activity: Activity[];
};
export type LibraryResource = {
  resource_id: string;
  name: string;
  url: string;
  skills: string[];
  saved: boolean;
};
export type SearchResult = {
  id: string;
  kind: "Role" | "Skill" | "Resource";
  name: string;
  url: string | null;
};

const get = async (path: string, token: string) =>
  (await apiClient.send("GET", `/api/v1/coaching/${path}`, undefined, token))
    .body;

export const getProgress = (token: string) =>
  get("progress", token) as Promise<Progress>;

export const getResources = (token: string) =>
  get("resources", token) as Promise<LibraryResource[]>;

export const searchCareer = (token: string, query: string) =>
  get(`search?q=${encodeURIComponent(query)}`, token) as Promise<
    SearchResult[]
  >;

export async function setBookmark(
  token: string,
  resourceId: string,
  saved: boolean,
): Promise<void> {
  await apiClient.send(
    saved ? "PUT" : "DELETE",
    `/api/v1/coaching/bookmarks/${encodeURIComponent(resourceId)}`,
    undefined,
    token,
    undefined,
    [200],
  );
}

// The local model can need a minute when it is busy or has just started.
const patientClient = new ApiClient(undefined, 200_000);

export async function askAssistant(
  token: string,
  question: string,
): Promise<{ answer: string; model: string }> {
  const { body } = await patientClient.send(
    "POST",
    "/api/v1/coaching/assistant",
    JSON.stringify({ question }),
    token,
    undefined,
    [200],
    "application/json",
  );
  return body as { answer: string; model: string };
}
