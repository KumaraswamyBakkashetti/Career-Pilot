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
  correctInterviewTranscript: vi.fn(),
  getStructuredFeedback: vi.fn(),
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
  render(
    <InterviewHistory token="token" onClose={vi.fn()} onPractice={vi.fn()} />,
  );
  expect(await screen.findByText(/Ended early/)).toBeInTheDocument();
  fireEvent.click(
    screen.getByRole("button", { name: /^View results: Backend Developer/ }),
  );
  expect(screen.getByText("I build APIs.")).toBeInTheDocument();
  expect(
    screen.getByRole("button", { name: "Score my answers" }),
  ).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Back to history" }));
  // Scores may have arrived meanwhile, so the list is loaded again.
  await waitFor(() => expect(listInterviewSessions).toHaveBeenCalledTimes(2));
  fireEvent.click(screen.getByRole("button", { name: /^Delete: / }));
  fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
  expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  expect(deleteInterviewSession).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: /^Delete: / }));
  fireEvent.click(screen.getByRole("button", { name: "Delete interview" }));
  await waitFor(() =>
    expect(deleteInterviewSession).toHaveBeenCalledWith(
      "token",
      "interview_test",
    ),
  );
  expect(await screen.findByText("No interviews yet")).toBeInTheDocument();
});
