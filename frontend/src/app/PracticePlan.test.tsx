import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";
import {
  getPracticePlan,
  type PlannedSkill,
  type SkillObservation,
} from "../api/coaching";
import { reasonFor, resultFor } from "./planWording";
import { PracticePlan } from "./PracticePlan";

vi.mock("../api/coaching", () => ({ getPracticePlan: vi.fn() }));

const seen = (
  session_id: string,
  met: number,
  missing: string[] = [],
): SkillObservation => ({
  session_id,
  observed_at: "2026-01-01T00:00:00Z",
  met,
  total: 4,
  missing,
});
const skill = (
  name: string,
  changes: Partial<PlannedSkill> = {},
): PlannedSkill => ({
  skill_id: `skill_${name.toLowerCase()}`,
  skill_name: name,
  importance: "CORE",
  resume_status: "UNVERIFIED",
  state: "NOT_TESTED",
  observations: [],
  resources: [],
  ...changes,
});
const plan = (...items: PlannedSkill[]) =>
  vi.mocked(getPracticePlan).mockResolvedValue({
    role_id: "role_backend",
    rule_version: "priority-rules-v1",
    items,
  });

beforeEach(() => vi.resetAllMocks());

it("shows three next skills with a reason, and practises the chosen one", async () => {
  plan(
    skill("SQL", {
      state: "NEEDS_PRACTICE",
      observations: [seen("a", 2, ["Costs and limits", "Method or example"])],
      resources: [{ name: "PostgreSQL docs", url: "https://example.test/" }],
    }),
    skill("HTTP"),
    skill("Git"),
    skill("Linux"),
  );
  const onPractise = vi.fn();
  render(<PracticePlan token="token" onPractise={onPractise} />);
  fireEvent.click(await screen.findByRole("button", { name: "Practise SQL" }));
  expect(onPractise).toHaveBeenCalledWith("skill_sql");
  expect(
    screen.getByText(
      /Not found in your last answer: Costs and limits, Method or example\./,
    ),
  ).toBeInTheDocument();
  expect(screen.getByRole("link", { name: /PostgreSQL docs/ })).toHaveAttribute(
    "href",
    "https://example.test/",
  );
  expect(screen.getAllByRole("button", { name: /^Practise / })).toHaveLength(3);
  expect(screen.getByText("Other skills for this role (1)")).toBeVisible();
});

it("says what one interview changed", async () => {
  plan(skill("SQL", { observations: [seen("new", 3), seen("old", 1)] }));
  render(<PracticePlan token="token" sessionId="new" onPractise={vi.fn()} />);
  expect(
    await screen.findByText(
      /tested SQL: 3 of 4 checks found, compared with 1 of 4 last time/,
    ),
  ).toBeInTheDocument();
});

it("does not claim a change when the interview tested no skill", async () => {
  plan(skill("SQL"));
  render(<PracticePlan token="token" sessionId="new" onPractise={vi.fn()} />);
  expect(
    await screen.findByText(/your plan has not changed/),
  ).toBeInTheDocument();
});

it("can be loaded again after a failure", async () => {
  vi.mocked(getPracticePlan).mockRejectedValueOnce(new Error("offline"));
  render(<PracticePlan token="token" onPractise={vi.fn()} />);
  const retry = await screen.findByRole("button", { name: "Try again" });
  plan(skill("SQL"));
  fireEvent.click(retry);
  expect(
    await screen.findByRole("button", { name: "Practise SQL" }),
  ).toBeInTheDocument();
});

it("keeps unknown separate from weak", () => {
  expect(reasonFor(skill("SQL"))).toBe(
    "A core skill for your role. We have not seen it on your resume or in an interview.",
  );
  expect(resultFor(skill("SQL"), "any")).toBe("");
});
