import type {
  CompanyFindings,
  Mentioned,
  QuestionKind,
  ReportedQuestion,
} from "../api/company";
import { MAX_CUSTOM_QUESTIONS } from "./interviewRounds";

/** Turns what was found about a company into steps to prepare. Fixed rules, no guesses. */

type StageRule = {
  key: "test" | "call" | "code" | "design" | "ai" | "people" | "other";
  name: string;
  about: string;
  rounds: string[];
  kinds: QuestionKind[];
  /** Only questions about these belong here. */
  only?: string[];
};
export type Topic = {
  name: string;
  /** Pages that mention it, or null when only the questions were counted. */
  pages: number | null;
  questions: number;
};
export type Stage = Pick<StageRule, "key" | "name" | "about"> & {
  mentioned: Mentioned[];
  questions: ReportedQuestion[];
  topics: Topic[];
  /** Worth practising, but not one of the reported rounds for this role. */
  extra: boolean;
};

const FEW_PAGES = 5;
const FEW_QUESTIONS = 10;
const SOON = 10;
const AI_ROLE = /\b(ai|ml|machine learning|data scien\w+|deep learning)\b/i;
/** In the order these rounds usually happen. */
const STAGES: StageRule[] = [
  {
    key: "test",
    name: "Online test",
    about: "Usually timed coding problems that you solve alone in a browser.",
    rounds: ["Online test"],
    kinds: ["dsa"],
  },
  {
    key: "call",
    name: "Phone screen",
    about: "Usually a short call about you, your projects and why you applied.",
    rounds: ["Recruiter or phone screen"],
    kinds: ["behavioral"],
    only: ["About you", "Why this company", "Your projects"],
  },
  {
    key: "code",
    name: "Coding and technical",
    about:
      "Usually you solve a problem while explaining it, then answer questions about the basics.",
    rounds: ["Coding or technical round"],
    kinds: ["dsa", "technical"],
  },
  {
    key: "design",
    name: "System design",
    about: "Usually you plan a large system out loud and explain your choices.",
    rounds: ["System design round"],
    kinds: ["system_design"],
  },
  {
    key: "ai",
    name: "AI and machine learning",
    about: "Usually questions about models, data and how to measure results.",
    rounds: ["Machine learning round"],
    kinds: ["ai"],
  },
  {
    key: "people",
    name: "Behavioural and HR",
    about: "Usually real examples from your own work, studies and projects.",
    rounds: [
      "Group discussion",
      "Managerial round",
      "Behavioural round",
      "HR round",
    ],
    kinds: ["behavioral"],
  },
  {
    key: "other",
    name: "Other questions",
    about: "Reported questions that do not clearly belong to one round.",
    rounds: [],
    kinds: ["other"],
  },
];

export const littleFound = ({ sources, questions }: CompanyFindings) =>
  sources.length < FEW_PAGES || questions.length < FEW_QUESTIONS;

/** A share of pages in words, because it is not a chance of being asked. */
export function howOften(pages: number, total: number): string {
  if (pages >= total * 0.4) return "Often mentioned";
  return pages >= total * 0.2 ? "Sometimes mentioned" : "Rarely mentioned";
}

function topicsOf(
  { dsa, ai }: CompanyFindings,
  kinds: QuestionKind[],
  questions: ReportedQuestion[],
): Topic[] {
  const asked = new Map<string, number>();
  for (const name of questions.flatMap(({ topics }) => topics))
    asked.set(name, (asked.get(name) ?? 0) + 1);
  const counted = [
    ...(kinds.includes("dsa") ? dsa : []),
    ...(kinds.includes("ai") ? ai : []),
  ].map(({ name, pages }) => ({
    name,
    pages,
    questions: asked.get(name) ?? 0,
  }));
  const names = new Set(counted.map(({ name }) => name));
  const others = [...asked]
    .filter(([name]) => !names.has(name))
    .map(([name, count]) => ({ name, pages: null, questions: count }))
    .sort((a, b) => b.questions - a.questions);
  return [...counted, ...others];
}

/** The most useful questions first. */
export function inOrder(findings: CompanyFindings): ReportedQuestion[] {
  const pages = new Map(
    [...findings.dsa, ...findings.ai].map((item) => [item.name, item.pages]),
  );
  const weight = ({ topics }: ReportedQuestion) =>
    Math.max(0, ...topics.map((name) => pages.get(name) ?? 1));
  // Another company's questions last; then what most pages report; then the widest topics.
  const order = (a: ReportedQuestion, b: ReportedQuestion) =>
    Number(Boolean(a.names)) - Number(Boolean(b.names)) ||
    b.also.length - a.also.length ||
    weight(b) - weight(a);
  return [...findings.questions].sort(order);
}

export function stagesOf(findings: CompanyFindings, role: string): Stage[] {
  const ordered = inOrder(findings);
  return STAGES.map(({ key, name, about, rounds, kinds, only }) => {
    const mentioned = findings.rounds.filter((item) =>
      rounds.includes(item.name),
    );
    const questions = ordered.filter(
      ({ kind, topics }) =>
        kinds.includes(kind) &&
        (!only || topics.some((topic) => only.includes(topic))),
    );
    return {
      key,
      name,
      about,
      mentioned,
      questions,
      topics: topicsOf(findings, kinds, questions),
      extra: !mentioned.length || (key === "ai" && !AI_ROLE.test(role)),
    };
  }).filter(
    ({ mentioned, questions, key }) =>
      questions.length || (mentioned.length && key !== "ai"),
  );
}

/** Questions that were not practised yet come first. */
export function pickQuestions(
  questions: ReportedQuestion[],
  practised: string[],
): string[] {
  const texts = questions.map(({ text }) => text);
  return [
    ...texts.filter((text) => !practised.includes(text)),
    ...texts.filter((text) => practised.includes(text)),
  ].slice(0, MAX_CUSTOM_QUESTIONS);
}

/** A few questions from every reported round, for a student with little time. */
export function soonQuestions(stages: Stage[]): ReportedQuestion[] {
  const rounds = stages.filter(({ extra }) => !extra);
  const from = rounds.length ? rounds : stages;
  const found = new Set<ReportedQuestion>();
  const longest = Math.max(0, ...from.map((stage) => stage.questions.length));
  for (let index = 0; index < longest; index += 1)
    for (const { questions } of from) {
      const next = questions[index];
      if (next && found.size < SOON) found.add(next);
    }
  return [...found];
}

const joined = (names: string[]) =>
  names.length > 1
    ? `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`
    : names[0];

export function summaryOf(stages: Stage[], { dsa }: CompanyFindings): string {
  const rounds = stages.filter(({ extra }) => !extra);
  const parts = [];
  if (rounds.length)
    parts.push(
      `The pages describe ${rounds.length} ${rounds.length === 1 ? "kind" : "kinds"} of round.`,
    );
  if (dsa.length)
    parts.push(
      `The coding topics they mention most are ${joined(dsa.slice(0, 3).map(({ name }) => name.toLowerCase()))}.`,
    );
  return parts.join(" ");
}

/** People type "google" and "tcs". */
export function properName(company: string): string {
  if (company !== company.toLowerCase()) return company;
  return company.length <= 3
    ? company.toUpperCase()
    : company.replace(/(^|\s)\S/g, (letter) => letter.toUpperCase());
}
