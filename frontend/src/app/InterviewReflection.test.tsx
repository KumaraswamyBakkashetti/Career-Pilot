import { fireEvent, render, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { InterviewReflection } from "./InterviewReflection";
import { evaluateInterview } from "../api/interview";

vi.mock("../api/interview", () => ({ evaluateInterview: vi.fn() }));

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
