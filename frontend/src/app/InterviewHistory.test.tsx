import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { InterviewHistory } from "./InterviewHistory";
import {
  deleteInterviewSession,
  listInterviewSessions,
} from "../api/interview";

vi.mock("../api/interview", () => ({
  listInterviewSessions: vi.fn(),
  deleteInterviewSession: vi.fn(),
  saveInterviewSession: vi.fn(),
  evaluateInterview: vi.fn(),
}));

it("opens and deletes an early-ended saved transcript", async () => {
  vi.mocked(listInterviewSessions).mockResolvedValue([
    {
      session_id: "interview_test",
      role_name: "Backend Developer",
      status: "ended_early",
      turns: [
        {
          stage: "introduction",
          question: "Introduce yourself?",
          answer: "I build APIs.",
        },
      ],
      created_at: "2026-01-01T00:00:00Z",
      updated_at: "2026-01-01T00:00:00Z",
    },
  ]);
  vi.mocked(deleteInterviewSession).mockResolvedValue(undefined);
  const confirm = vi.spyOn(window, "confirm").mockReturnValue(true);
  render(<InterviewHistory token="token" onClose={vi.fn()} />);
  expect(await screen.findByText(/Ended early/)).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: /View transcript/ }));
  expect(screen.getByDisplayValue("I build APIs.")).toBeInTheDocument();
  expect(
    screen.getByText(/Structured interview scoring is not available/),
  ).toBeInTheDocument();
  fireEvent.click(
    screen.getAllByRole("button", { name: /Back to history/ })[0]!,
  );
  fireEvent.click(screen.getByRole("button", { name: "Delete" }));
  await waitFor(() =>
    expect(deleteInterviewSession).toHaveBeenCalledWith(
      "token",
      "interview_test",
    ),
  );
  expect(
    await screen.findByText(/No saved interviews yet/),
  ).toBeInTheDocument();
  confirm.mockRestore();
});
