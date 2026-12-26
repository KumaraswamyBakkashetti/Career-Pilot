import { apiClient } from "./client";

export type QuestionKind =
  "dsa" | "ai" | "system_design" | "technical" | "behavioral" | "other";
/** How many of the pages that were read mention it. */
export type Mentioned = { name: string; pages: number };
export type ReportedQuestion = {
  text: string;
  /** Everything the page says, when `text` is a shorter version. */
  full_text: string | null;
  kind: QuestionKind;
  topics: string[];
  /** Other pages that report the same question. */
  also: string[];
  /** Another company in the question, so it was probably asked there. */
  names: string | null;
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
  /** On a ready guide: why it could not be searched again, so it is an older one. */
  error: string | null;
  searched_at: string | null;
  findings: CompanyFindings | null;
  /** Texts of the questions this student has answered in an interview. */
  practised: string[];
  /** Hints and answers can be asked for. */
  answers: boolean;
};
export type Answer = {
  /** About the student's own life: there are steps, and never an answer. */
  personal: boolean;
  hint: string;
  answer: string;
  points: string[];
  code: string;
  complexity: string;
  avoid: string;
  follow_up: string;
  model: string;
};

const PATH = "/api/v1/coaching/companies";

/** Starts a search, or returns the guide that was saved earlier. */
export async function requestCompanyGuide(
  token: string,
  company: string,
  again = false,
): Promise<CompanyGuide> {
  const { body } = await apiClient.send(
    "POST",
    PATH,
    JSON.stringify(again ? { company, again } : { company }),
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

/** Written by a model the first time anyone asks, then saved. */
export async function getAnswer(
  token: string,
  guideId: string,
  question: string,
): Promise<Answer> {
  return (
    await apiClient.send(
      "POST",
      `${PATH}/${guideId}/answers`,
      JSON.stringify({ question }),
      token,
      undefined,
      [200],
      "application/json",
    )
  ).body as Answer;
}
