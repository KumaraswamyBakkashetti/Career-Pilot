import { expect, it } from "vitest";
import type { PractisedInterview } from "../api/coaching";
import type { InterviewType } from "../api/interview";
import {
  activityText,
  changeSinceLast,
  dayStreak,
  greeting,
  recommended,
  roundAverages,
  scoredInterviews,
  timeAgo,
} from "./insights";
import { questionLines } from "./interviewWording";

const NOW = new Date(2026, 11, 26, 9, 30);
const daysAgo = (days: number) =>
  new Date(2026, 11, 26 - days, 9, 0).toISOString();
const interview = (
  percent: number | null,
  interview_type: InterviewType = "full",
  rounds: PractisedInterview["rounds"] = [],
): PractisedInterview => ({
  session_id: crypto.randomUUID(),
  interview_type,
  role_name: "Backend Developer",
  held_at: daysAgo(0),
  answers: 4,
  percent,
  rounds,
});

it("greets by the time of day", () => {
  const at = (hour: number) => greeting(new Date(2026, 0, 1, hour));
  expect([5, 12, 18, 2].map(at)).toEqual([
    "Good morning",
    "Good afternoon",
    "Good evening",
    "Good evening",
  ]);
});

it("says how long ago something was", () => {
  expect(timeAgo(daysAgo(0), NOW)).toBe("30 minutes ago");
  expect(timeAgo(daysAgo(1), NOW)).toBe("1 day ago");
  expect(timeAgo(NOW.toISOString(), NOW)).toBe("Just now");
});

it("counts days in a row, and does not end a streak before today is over", () => {
  expect(dayStreak([], NOW)).toBe(0);
  expect(dayStreak([daysAgo(0), daysAgo(0), daysAgo(1)], NOW)).toBe(2);
  expect(dayStreak([daysAgo(1), daysAgo(2)], NOW)).toBe(2);
  expect(dayStreak([daysAgo(2)], NOW)).toBe(0);
});

it("compares a score only with the last one of the same type", () => {
  const newestFirst = [
    interview(60),
    interview(null, "hr"),
    interview(90, "technical"),
    interview(45),
  ];
  const scored = scoredInterviews(newestFirst);
  expect(scored.map((item) => item.percent)).toEqual([45, 90, 60]);
  expect(changeSinceLast(scored)).toBe(15);
  expect(changeSinceLast(scored.slice(0, 2))).toBeNull();
  expect(changeSinceLast([])).toBeNull();
});

it("averages each round over the interviews that had it", () => {
  const round = (score: number) => [
    { key: "project", label: "Projects", score },
  ];
  expect(
    roundAverages([
      interview(50, "full", round(4)),
      interview(70, "full", round(7)),
    ]),
  ).toEqual([{ label: "Projects", count: 2, average: 5.5 }]);
});

it("describes activity in words", () => {
  expect(activityText({ kind: "INTERVIEW", subject: "hr", at: "" })).toBe(
    "HR interview practised",
  );
  expect(activityText({ kind: "SKILL", subject: "SQL", at: "" })).toBe(
    "Skill confirmed: SQL",
  );
});

it("recommends each resource once, for the first skill that still needs it", () => {
  const skill = (
    skill_name: string,
    state: "NOT_TESTED" | "ANSWERED_WELL",
  ) => ({
    skill_id: skill_name,
    skill_name,
    importance: "CORE",
    resume_status: "UNVERIFIED",
    state,
    observations: [],
    resources: [],
  });
  const resource = (resource_id: string, ...skills: string[]) => ({
    resource_id,
    name: resource_id,
    url: "https://example.test/",
    skills,
    saved: false,
  });
  const found = recommended(
    [
      skill("Git", "ANSWERED_WELL"),
      skill("SQL", "NOT_TESTED"),
      skill("Joins", "NOT_TESTED"),
    ],
    [resource("git", "Git"), resource("postgres", "Joins", "SQL")],
  );
  expect(found.map((item) => [item.resource.resource_id, item.skill])).toEqual([
    ["postgres", "SQL"],
  ]);
});

it("reads one question per line, at most five", () => {
  expect(questionLines("  Why us?  \n\nhm\nWhy now?")).toEqual([
    "Why us?",
    "Why now?",
  ]);
  expect(questionLines("Why this job?\n".repeat(8))).toHaveLength(5);
});
