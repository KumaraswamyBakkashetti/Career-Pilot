import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";
import { ApiError } from "../api/client";
import {
  evaluateInterview,
  getStructuredFeedback,
  type StructuredFeedback,
} from "../api/interview";
import { InterviewReflection } from "./InterviewReflection";

vi.mock("../api/interview", () => ({
  evaluateInterview: vi.fn(),
  getStructuredFeedback: vi.fn(),
}));

const FEEDBACK: StructuredFeedback = {
  model: "local",
  readiness: {
    overall_score: 7,
    overall_percent: 70,
    level: "Partial session",
    summary: "Finish all four rounds.",
    rounds_completed: 1,
    total_rounds: 4,
    strengths: [],
    focus_areas: ["Self-introduction"],
  },
  categories: [
    {
      key: "introduction",
      label: "Self-introduction",
      basis: "Checklist",
      score: 7,
      evidence: "",
      recommendation: "Name the tools you know best.",
      checks: [
        { label: "Relevant experience", met: true },
        { label: "Specific skills", met: false },
      ],
    },
    {
      key: "project",
      label: "Projects",
      basis: "Checklist",
      score: null,
      evidence: "",
      recommendation: "Answer a question in this round.",
    },
  ],
};
const TURNS = [
  {
    label: "Introduction",
    stage: "introduction" as const,
    question: "Who are you?",
    answer: "I build APIs",
  },
];

beforeEach(() => vi.resetAllMocks());

function open(props: Partial<Parameters<typeof InterviewReflection>[0]> = {}) {
  const handlers = {
    onBack: vi.fn(),
    onClose: vi.fn(),
    onSave: vi.fn().mockResolvedValue(undefined),
  };
  render(
    <InterviewReflection
      token="token"
      sessionId="interview_test"
      initialTurns={TURNS}
      {...handlers}
      {...props}
    />,
  );
  return handlers;
}

function correct(text: string, label = "Introduction") {
  fireEvent.click(
    screen.getByRole("button", { name: `Correct answer: ${label}` }),
  );
  fireEvent.change(
    screen.getByRole("textbox", { name: `Your answer: ${label}` }),
    { target: { value: text } },
  );
}

it("scores a finished interview straight away and shows what was missing", async () => {
  vi.mocked(getStructuredFeedback).mockResolvedValue(FEEDBACK);
  open({ autoScore: true });
  expect(screen.getByText(/Checking your answers/)).toBeInTheDocument();
  expect(await screen.findByText("7.0")).toBeInTheDocument();
  expect(screen.getByText("7 / 10")).toBeInTheDocument();
  expect(screen.getByText("Not scored")).toBeInTheDocument();
  expect(screen.getByText("Specific skills")).toHaveTextContent("Not found");
  expect(screen.getByText("Relevant experience")).toHaveTextContent("Found");
  // Nothing changed, so scoring again would give the same result.
  expect(
    screen.queryByRole("button", { name: "Score again" }),
  ).not.toBeInTheDocument();
});

it("keeps old scores but marks them outdated after a correction", async () => {
  vi.mocked(getStructuredFeedback).mockResolvedValue(FEEDBACK);
  const { onSave } = open({ savedFeedback: FEEDBACK });
  expect(getStructuredFeedback).not.toHaveBeenCalled();
  correct("I build payment APIs");
  expect(screen.getByText("7 / 10")).toBeInTheDocument();
  expect(screen.getByText(/describes the earlier wording/)).toBeInTheDocument();
  // The server scores its own copy, so the correction is saved before scoring.
  fireEvent.click(screen.getByRole("button", { name: "Save and score" }));
  await waitFor(() =>
    expect(
      screen.queryByText(/describes the earlier wording/),
    ).not.toBeInTheDocument(),
  );
  await waitFor(() => expect(getStructuredFeedback).toHaveBeenCalledTimes(1));
  expect(onSave).toHaveBeenCalledWith([
    expect.objectContaining({ answer: "I build payment APIs" }),
  ]);
  expect(onSave.mock.invocationCallOrder[0]).toBeLessThan(
    vi.mocked(getStructuredFeedback).mock.invocationCallOrder[0]!,
  );
});

it("does not score when the correction could not be saved", async () => {
  open({
    savedFeedback: FEEDBACK,
    onSave: vi.fn().mockRejectedValue(new Error("offline")),
  });
  correct("Changed");
  fireEvent.click(screen.getByRole("button", { name: "Save and score" }));
  expect(await screen.findByRole("alert")).toHaveTextContent(
    "could not be saved",
  );
  expect(getStructuredFeedback).not.toHaveBeenCalled();
  expect(screen.getByRole("textbox")).toHaveValue("Changed");
});

it("keeps the previous scores when scoring again fails", async () => {
  vi.mocked(getStructuredFeedback).mockRejectedValue(
    new ApiError("INTERVIEW_LLM_UNAVAILABLE", "down"),
  );
  // This round was answered but has no checklist, so it can be scored again.
  const unchecked = FEEDBACK.categories.map((item) => ({
    ...item,
    checks: [],
  }));
  open({ savedFeedback: { ...FEEDBACK, categories: unchecked } });
  fireEvent.click(screen.getByRole("button", { name: "Score again" }));
  expect(await screen.findByRole("alert")).toHaveTextContent("Start Ollama");
  expect(screen.getByText("7 / 10")).toBeInTheDocument();
});

it("asks before leaving with unsaved corrections", async () => {
  const { onBack, onClose } = open({ savedFeedback: FEEDBACK });
  correct("Changed");
  fireEvent.click(screen.getByRole("button", { name: "Back to interview" }));
  expect(onBack).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
  fireEvent.click(screen.getByRole("button", { name: "Close results" }));
  fireEvent.click(screen.getByRole("button", { name: "Leave without saving" }));
  expect(onClose).toHaveBeenCalledTimes(1);
});

it("can save or discard corrections, but never saves an empty answer", async () => {
  const { onSave, onBack } = open({ savedFeedback: FEEDBACK });
  correct(" ");
  expect(
    screen.getByRole("button", { name: "Save corrections" }),
  ).toBeDisabled();
  fireEvent.click(screen.getByRole("button", { name: "Discard" }));
  expect(screen.getByText("I build APIs")).toBeInTheDocument();
  correct("I build payment APIs");
  fireEvent.click(screen.getByRole("button", { name: "Save corrections" }));
  expect(await screen.findByText("Corrections saved.")).toBeInTheDocument();
  expect(onSave).toHaveBeenCalledTimes(1);
  fireEvent.click(screen.getByRole("button", { name: "Back to interview" }));
  expect(onBack).toHaveBeenCalledTimes(1);
});

it("compares only the opening answer in question practice", async () => {
  vi.mocked(evaluateInterview).mockResolvedValue({
    question: "Index?",
    reference: "Reference",
    semantic_similarity: 0.8,
    concept_keyword_groups: [{ aliases: ["writes"], matched: false }],
    warning: "Research",
  });
  const { onBack } = open({
    onSave: undefined,
    practice: { questionId: "sql_index", openingQuestion: "Index?" },
    initialTurns: [
      { question: "Index?", answer: "Draft answer" },
      { question: "Why?", answer: "Follow-up" },
    ],
  });
  correct("Corrected answer", "Question 1");
  fireEvent.click(
    screen.getByRole("button", { name: "Compare my opening answer" }),
  );
  expect(await screen.findByText("0.800")).toBeInTheDocument();
  expect(evaluateInterview).toHaveBeenCalledWith(
    "token",
    "sql_index",
    "Corrected answer",
  );
  correct("Corrected follow-up", "Question 2");
  expect(
    screen.queryByText(/describes the earlier wording/),
  ).not.toBeInTheDocument();
  correct("Changed again", "Question 1");
  expect(screen.getByText(/describes the earlier wording/)).toBeInTheDocument();
  // Practice is not saved, so going back hands the corrections over instead.
  fireEvent.click(screen.getByRole("button", { name: "Back to interview" }));
  expect(onBack).toHaveBeenCalledWith([
    { question: "Index?", answer: "Changed again" },
    { question: "Why?", answer: "Corrected follow-up" },
  ]);
});
