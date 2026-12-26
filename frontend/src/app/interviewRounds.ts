import type { InterviewType, StructuredStage } from "../api/interview";

export type Round = { key: string; title: string; detail: string };
export const MAX_CUSTOM_QUESTIONS = 5;

export const INTERVIEW_TYPES: Record<
  InterviewType,
  {
    title: string;
    short: string;
    detail: string;
    intro: string;
    rounds: Round[];
  }
> = {
  full: {
    title: "Full interview",
    short: "Full",
    detail: "Every round, about eight questions",
    intro:
      "Four rounds and about eight questions, based on your role and resume.",
    rounds: [
      {
        key: "introduction",
        title: "Introduction",
        detail: "Background & fit",
      },
      { key: "project", title: "Projects", detail: "Ownership & design" },
      { key: "technical", title: "Technical", detail: "Role & core skills" },
      { key: "final", title: "Final round", detail: "DSA or AI reasoning" },
    ],
  },
  technical: {
    title: "Technical interview",
    short: "Technical",
    detail: "One skill in depth, then a problem",
    intro: "Two rounds and about four questions on one skill and one problem.",
    rounds: [
      { key: "technical", title: "Technical", detail: "Role & core skills" },
      { key: "final", title: "Final round", detail: "DSA or AI reasoning" },
    ],
  },
  behavioral: {
    title: "Behavioural interview",
    short: "Behavioural",
    detail: "Teamwork, challenges and leadership",
    intro: "Three rounds and six questions about things you have done.",
    rounds: [
      { key: "teamwork", title: "Teamwork", detail: "Working with others" },
      { key: "challenge", title: "Challenges", detail: "When things go wrong" },
      { key: "leadership", title: "Leadership", detail: "Taking the lead" },
    ],
  },
  hr: {
    title: "HR interview",
    short: "HR",
    detail: "Motivation, strengths and goals. Not scored",
    intro:
      "Three rounds and six questions about you. You get tips to check your answers, not a score.",
    rounds: [
      { key: "motivation", title: "Motivation", detail: "Why this work" },
      { key: "strengths", title: "Strengths", detail: "What you do well" },
      { key: "goals", title: "Career goals", detail: "Where you are heading" },
    ],
  },
  custom: {
    title: "Custom interview",
    short: "Custom",
    detail: "Your own questions, up to five. Not scored",
    intro:
      "Only the questions you write. You get tips to check your answers, not a score.",
    rounds: Array.from({ length: MAX_CUSTOM_QUESTIONS }, (_, index) => ({
      key: `custom_${index + 1}`,
      title: `Question ${index + 1}`,
      detail: "Your question",
    })),
  },
};
export const TYPE_KEYS = Object.keys(INTERVIEW_TYPES) as InterviewType[];

export const STAGE_LABELS = Object.fromEntries(
  Object.values(INTERVIEW_TYPES).flatMap(({ rounds }) =>
    rounds.flatMap(({ key, title }) => [
      [key, title],
      [`${key}_followup`, `${title} follow-up`],
    ]),
  ),
) as Record<StructuredStage, string>;
