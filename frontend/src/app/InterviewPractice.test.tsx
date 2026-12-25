import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { InterviewPractice } from "./InterviewPractice";

afterEach(() => vi.unstubAllGlobals());

it("requires transcript review before sending corrected text for evaluation", async () => {
  const fetchMock = vi.fn(
    async (input: string | URL | Request, init?: RequestInit) => {
      const url = String(input);
      if (url.endsWith("/questions"))
        return new Response(
          JSON.stringify([
            { id: "sql_index", domain: "SQL", question: "What is an index?" },
          ]),
        );
      if (url.endsWith("/transcribe"))
        return new Response(JSON.stringify({ transcript: "draft" }));
      if (url.endsWith("/follow-up"))
        return new Response(
          JSON.stringify({
            model: "qwen2.5:1.5b",
            question: "What about writes?",
          }),
        );
      if (url.endsWith("/evaluate"))
        return new Response(
          JSON.stringify({
            semantic_similarity: 0.8,
            reference: "Reference",
            concept_keyword_groups: [],
            warning: "Research only",
          }),
        );
      throw new Error(`Unexpected request ${url} ${init?.method}`);
    },
  );
  vi.stubGlobal("fetch", fetchMock);
  render(<InterviewPractice token="token" />);
  await screen.findByRole("heading", { name: "What is an index?" });
  fireEvent.change(screen.getByLabelText(/Answer recording/), {
    target: { files: [new File(["wav"], "answer.wav", { type: "audio/wav" })] },
  });
  fireEvent.click(screen.getByRole("button", { name: "Transcribe answer" }));
  const transcript = await screen.findByLabelText(
    "Review and correct the transcript",
  );
  const button = screen.getByRole("button", { name: "Compare with reference" });
  expect(button).toBeDisabled();
  fireEvent.change(transcript, { target: { value: "corrected answer" } });
  fireEvent.click(
    screen.getByLabelText("I reviewed and corrected the transcript."),
  );
  fireEvent.click(button);
  await screen.findByText("Research only");
  const call = fetchMock.mock.calls.find(([input]) =>
    String(input).endsWith("/evaluate"),
  );
  await waitFor(() => expect(call).toBeDefined());
  expect(JSON.parse(String(call?.[1]?.body))).toEqual({
    question_id: "sql_index",
    transcript: "corrected answer",
    confirmed_reviewed: true,
  });
  fireEvent.click(
    screen.getByRole("button", { name: "Ask a follow-up question" }),
  );
  expect(
    await screen.findByRole("heading", { name: "What about writes?" }),
  ).toBeInTheDocument();
  expect(
    screen.queryByRole("button", { name: "Compare with reference" }),
  ).not.toBeInTheDocument();
  const followUpCall = fetchMock.mock.calls.find(([input]) =>
    String(input).endsWith("/follow-up"),
  );
  expect(JSON.parse(String(followUpCall?.[1]?.body))).toEqual({
    question_id: "sql_index",
    transcript: "corrected answer",
    confirmed_reviewed: true,
    current_question: "What is an index?",
    history: [],
  });
});
