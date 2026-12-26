import { ApiClient, apiClient } from "./client";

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
