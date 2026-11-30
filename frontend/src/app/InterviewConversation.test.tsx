import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { InterviewPractice } from "./InterviewPractice";

vi.mock("./InterviewRecorder", () => ({
  InterviewRecorder: ({
    questionText,
    autoStart,
    onFile,
    onSessionStart,
  }: {
    questionText: string;
    autoStart: boolean;
    onFile: (file: File) => void;
    onSessionStart: () => void;
  }) => (
    <div>
      <p>
        Recorder: {questionText} {autoStart ? "automatic" : "manual"}
      </p>
      <button onClick={onSessionStart}>Start test session</button>
      <button onClick={() => onFile(new File(["audio"], "answer.wav"))}>
        Finish test answer
      </button>
    </div>
  ),
}));
afterEach(() => vi.unstubAllGlobals());

it("generates and starts the next spoken turn using the unreviewed transcript", async () => {
  const fetchMock = vi.fn(
    async (input: string | URL | Request, init?: RequestInit) => {
      void init;
      const url = String(input);
      if (url.endsWith("/questions"))
        return new Response(
          JSON.stringify([
            { id: "sql_index", domain: "SQL", question: "What is an index?" },
          ]),
        );
      if (url.endsWith("/transcribe"))
        return new Response(
          JSON.stringify({ transcript: "Indexes can slow writes." }),
        );
      if (url.endsWith("/follow-up"))
        return new Response(
          JSON.stringify({
            question: "Why can writes slow down?",
            model: "test",
          }),
        );
      throw new Error(`Unexpected request: ${url}`);
    },
  );
  vi.stubGlobal("fetch", fetchMock);
  render(<InterviewPractice token="token" />);
  await screen.findByText(/Recorder: What is an index/);
  fireEvent.click(screen.getByRole("button", { name: "Start test session" }));
  fireEvent.click(screen.getByRole("button", { name: "Finish test answer" }));
  await screen.findByText(/Recorder: Why can writes slow down\? automatic/);
  const call = fetchMock.mock.calls.find(([input]) =>
    String(input).endsWith("/follow-up"),
  );
  expect(JSON.parse(String(call?.[1]?.body)).confirmed_reviewed).toBe(false);
  expect(
    screen.getAllByText("Indexes can slow writes.").length,
  ).toBeGreaterThan(0);
  fireEvent.click(screen.getByRole("button", { name: "End conversation" }));
  await waitFor(() =>
    expect(
      screen.queryByRole("button", { name: "End conversation" }),
    ).not.toBeInTheDocument(),
  );
  expect(
    screen.getByRole("heading", { name: /Your interview, in perspective/ }),
  ).toBeInTheDocument();
  expect(
    screen.getByRole("button", { name: /Explore research feedback/ }),
  ).toBeDisabled();
});

it("does not start a follow-up that arrives after the conversation is stopped", async () => {
  let finish: ((response: Response) => void) | undefined;
  const pending = new Promise<Response>((resolve) => {
    finish = resolve;
  });
  const fetchMock = vi.fn(async (input: string | URL | Request) => {
    const url = String(input);
    if (url.endsWith("/questions"))
      return new Response(
        JSON.stringify([
          { id: "sql_index", domain: "SQL", question: "What is an index?" },
        ]),
      );
    if (url.endsWith("/transcribe"))
      return new Response(JSON.stringify({ transcript: "A useful index." }));
    if (url.endsWith("/follow-up")) return pending;
    throw new Error(`Unexpected request: ${url}`);
  });
  vi.stubGlobal("fetch", fetchMock);
  render(<InterviewPractice token="token" />);
  await screen.findByText(/Recorder: What is an index/);
  fireEvent.click(screen.getByRole("button", { name: "Start test session" }));
  fireEvent.click(screen.getByRole("button", { name: "Finish test answer" }));
  await waitFor(() =>
    expect(
      fetchMock.mock.calls.some(([input]) =>
        String(input).endsWith("/follow-up"),
      ),
    ).toBe(true),
  );
  fireEvent.click(screen.getByRole("button", { name: "End conversation" }));
  finish?.(
    new Response(
      JSON.stringify({ question: "Should never be spoken?", model: "test" }),
    ),
  );
  await waitFor(() =>
    expect(
      screen.queryByText(/Should never be spoken/),
    ).not.toBeInTheDocument(),
  );
});
