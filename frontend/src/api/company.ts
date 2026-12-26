import { apiClient } from "./client";

export type QuestionKind =
  "dsa" | "ai" | "system_design" | "technical" | "behavioral" | "other";
/** How many of the pages that were read mention it. */
export type Mentioned = { name: string; pages: number };
export type ReportedQuestion = {
  text: string;
  kind: QuestionKind;
  url: string;
  /** The day the page was published, when it says so. */
  published: string | null;
};
export type Source = { title: string; url: string };
export type CompanyFindings = {
  rounds: Mentioned[];
  /** Most widely mentioned first. */
  dsa: Mentioned[];
  ai: Mentioned[];
  questions: ReportedQuestion[];
  sources: Source[];
  /** Pages that are only linked, never read. */
  more: Source[];
};
export type CompanyGuide = {
  guide_id: string;
  company: string;
  role_name: string;
  status: "queued" | "ready" | "failed";
  error: string | null;
  searched_at: string | null;
  findings: CompanyFindings | null;
};

const PATH = "/api/v1/coaching/companies";

/** Starts a search, or returns the guide that was saved earlier. */
export async function requestCompanyGuide(
  token: string,
  company: string,
): Promise<CompanyGuide> {
  const { body } = await apiClient.send(
    "POST",
    PATH,
    JSON.stringify({ company }),
    token,
    undefined,
    [202],
    "application/json",
  );
  return body as CompanyGuide;
}

export async function getCompanyGuide(
  token: string,
  guideId: string,
): Promise<CompanyGuide> {
  return (await apiClient.send("GET", `${PATH}/${guideId}`, undefined, token))
    .body as CompanyGuide;
}
