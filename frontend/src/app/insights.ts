import type {
  Activity,
  LibraryResource,
  PlannedSkill,
  PractisedInterview,
} from "../api/coaching";
import type { InterviewType } from "../api/interview";
import { INTERVIEW_TYPES } from "./interviewRounds";

const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;

export function greeting(now = new Date()): string {
  const hour = now.getHours();
  if (hour >= 5 && hour < 12) return "Good morning";
  return hour >= 12 && hour < 18 ? "Good afternoon" : "Good evening";
}

export function timeAgo(iso: string, now = new Date()): string {
  const passed = now.getTime() - new Date(iso).getTime();
  const steps = [
    ["day", DAY],
    ["hour", 60 * MINUTE],
    ["minute", MINUTE],
  ] as const;
  for (const [unit, size] of steps) {
    const count = Math.floor(passed / size);
    if (count >= 1) return `${count} ${unit}${count === 1 ? "" : "s"} ago`;
  }
  return "Just now";
}

/** Days in a row with an interview. Today may still be missing without ending it. */
export function dayStreak(dates: string[], now = new Date()): number {
  const practised = new Set(dates.map((iso) => new Date(iso).toDateString()));
  const day = new Date(now);
  if (!practised.has(day.toDateString())) day.setDate(day.getDate() - 1);
  let streak = 0;
  while (practised.has(day.toDateString())) {
    streak += 1;
    day.setDate(day.getDate() - 1);
  }
  return streak;
}

/** Whole weeks from Monday to Sunday. Days that are still to come have no count. */
export function practiceDays(dates: string[], weeks: number, now = new Date()) {
  const counts = new Map<string, number>();
  for (const iso of dates) {
    const day = new Date(iso).toDateString();
    counts.set(day, (counts.get(day) ?? 0) + 1);
  }
  const sinceMonday = (now.getDay() + 6) % 7;
  return Array.from({ length: weeks * 7 }, (_, index) => {
    const day = new Date(now);
    day.setDate(day.getDate() - sinceMonday - (weeks - 1) * 7 + index);
    return {
      day,
      count: day > now ? null : (counts.get(day.toDateString()) ?? 0),
    };
  });
}

export type ScoredInterview = PractisedInterview & { percent: number };

/** Oldest first, ready for a chart. */
export const scoredInterviews = (interviews: PractisedInterview[]) =>
  interviews
    .filter((item): item is ScoredInterview => item.percent !== null)
    .reverse();

/** Only interviews of the same type ask comparable questions. */
export function changeSinceLast(scored: ScoredInterview[]): number | null {
  const latest = scored.at(-1);
  const before = scored
    .slice(0, -1)
    .filter((item) => item.interview_type === latest?.interview_type)
    .at(-1);
  return latest && before ? latest.percent - before.percent : null;
}

export function roundAverages(interviews: PractisedInterview[]) {
  const found = new Map<string, number[]>();
  for (const { rounds } of interviews)
    for (const { label, score } of rounds)
      found.set(label, [...(found.get(label) ?? []), score]);
  return [...found].map(([label, scores]) => ({
    label,
    count: scores.length,
    average: scores.reduce((sum, score) => sum + score, 0) / scores.length,
  }));
}

export function activityText({ kind, subject }: Activity): string {
  if (kind === "INTERVIEW")
    return `${INTERVIEW_TYPES[subject as InterviewType].title} practised`;
  if (kind === "RESUME") return `Resume added: ${subject}`;
  return kind === "SKILL"
    ? `Skill confirmed: ${subject}`
    : `Resource saved: ${subject}`;
}

/** Resources for the skills that still need work, in the order of the plan. */
export function recommended(
  skills: PlannedSkill[],
  resources: LibraryResource[],
): { resource: LibraryResource; skill: string }[] {
  const chosen = new Map<
    string,
    { resource: LibraryResource; skill: string }
  >();
  for (const { skill_name: skill, state } of skills)
    if (state !== "ANSWERED_WELL")
      for (const resource of resources)
        if (
          resource.skills.includes(skill) &&
          !chosen.has(resource.resource_id)
        )
          chosen.set(resource.resource_id, { resource, skill });
  return [...chosen.values()];
}
