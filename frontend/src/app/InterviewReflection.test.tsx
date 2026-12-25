import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { InterviewReflection } from "./InterviewReflection";
import { evaluateInterview, getStructuredFeedback } from "../api/interview";

vi.mock("../api/interview", () => ({
  evaluateInterview: vi.fn(),
  getStructuredFeedback: vi.fn(),
}));

it("requires transcript review, shows practice scores and invalidates them when edited", async () => {
  vi.mocked(getStructuredFeedback).mockResolvedValue({
    model: "local",
    categories: [
      {
        key: "introduction",
        label: "Self-introduction",
        basis: "Transcript-based estimate",
        score: 7,
        evidence: "I build APIs",
        recommendation: "Give an example.",
      },
      {
        key: "backend",
        label: "Backend knowledge",
        basis: "Transcript-based estimate",
        score: null,
        evidence: "",
        recommendation: "Practice a backend question.",
      },
    ],
  });
  const onSave = vi.fn().mockResolvedValue(undefined);
  render(
    <InterviewReflection
      token="token"
      sessionId="interview_test"
      onSave={onSave}
      questionId=""
      openingQuestion=""
      allowEvaluation={false}
      roleName="Backend Developer"
      onBack={vi.fn()}
      initialTurns={[
        {
          stage: "introduction",
          question: "Introduce yourself?",
          answer: "I build APIs",
        },
      ]}
    />,
  );
  const button = screen.getByRole("button", {
    name: "Generate practice feedback",
  });
  expect(button).toBeDisabled();
  fireEvent.click(
    screen.getByLabelText("I reviewed and corrected the interview transcript."),
  );
  fireEvent.click(button);
  expect(await screen.findByText("7 / 10")).toBeInTheDocument();
  expect(screen.getByText("7.0")).toBeInTheDocument();
  expect(screen.getByText(/Partial session/)).toBeInTheDocument();
  expect(screen.getByText("Not scored")).toBeInTheDocument();
  expect(getStructuredFeedback).toHaveBeenCalledWith(
    "token",
    "interview_test",
    false,
  );
  expect(onSave).not.toHaveBeenCalled();
  fireEvent.change(screen.getByLabelText("YOUR ANSWER · EDIT TRANSCRIPT"), {
    target: { value: "Changed answer" },
  });
  expect(screen.queryByText("7 / 10")).not.toBeInTheDocument();
  expect(button).toBeDisabled();
  // The server scores its own copy, so the correction is saved before scoring.
  fireEvent.click(
    screen.getByLabelText("I reviewed and corrected the interview transcript."),
  );
  fireEvent.click(button);
  await waitFor(() => expect(getStructuredFeedback).toHaveBeenCalledTimes(2));
  expect(onSave).toHaveBeenCalledWith([
    expect.objectContaining({ answer: "Changed answer" }),
  ]);
  expect(onSave.mock.invocationCallOrder[0]).toBeLessThan(
    vi.mocked(getStructuredFeedback).mock.invocationCallOrder[1]!,
  );
});

it("evaluates only the explicitly reviewed opening answer and invalidates feedback after edits", async () => {
  vi.mocked(evaluateInterview).mockResolvedValue({
    question: "Index?",
    reference: "Reference",
    semantic_similarity: 0.8,
    concept_keyword_groups: [{ aliases: ["writes"], matched: false }],
    warning: "Research",
  });
  const onBack = vi.fn();
  render(
    <InterviewReflection
      token="token"
      questionId="sql_index"
      openingQuestion="Index?"
      initialTurns={[
        { question: "Index?", answer: "Draft answer" },
        { question: "Why?", answer: "Follow-up" },
      ]}
      onBack={onBack}
    />,
  );
  const action = screen.getByRole("button", {
    name: /Explore research feedback/,
  });
  expect(action).toBeDisabled();
  fireEvent.change(screen.getByLabelText("YOUR ANSWER · EDIT TRANSCRIPT"), {
    target: { value: "Corrected answer" },
  });
  fireEvent.click(
    screen.getByLabelText("I reviewed and corrected the opening answer."),
  );
  fireEvent.click(action);
  expect(await screen.findByText("0.800")).toBeInTheDocument();
  expect(evaluateInterview).toHaveBeenCalledWith(
    "token",
    "sql_index",
    "Corrected answer",
  );
  fireEvent.click(screen.getByRole("button", { name: /Follow-up question/ }));
  fireEvent.change(screen.getByLabelText("YOUR ANSWER · EDIT TRANSCRIPT"), {
    target: { value: "Corrected follow-up" },
  });
  expect(screen.getByText("0.800")).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: /Opening question/ }));
  fireEvent.change(screen.getByLabelText("YOUR ANSWER · EDIT TRANSCRIPT"), {
    target: { value: "Changed again" },
  });
  expect(screen.queryByText("0.800")).not.toBeInTheDocument();
  expect(action).toBeDisabled();
  fireEvent.click(screen.getByRole("button", { name: "Return to practice →" }));
  expect(onBack).toHaveBeenCalledWith([
    { question: "Index?", answer: "Changed again" },
    { question: "Why?", answer: "Corrected follow-up" },
  ]);
});
