import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";
import { StructuredInterview } from "./StructuredInterview";
import { ApiError } from "../api/client";
import {
  checkInterviewSpeech,
  listInterviewSessions,
  getStructuredContext,
  getStructuredFeedback,
  transcribeInterview,
  createInterviewSession,
  finishInterviewSession,
  submitInterviewAnswer,
  type InterviewSession,
  type StructuredStage,
  type StructuredTurn,
} from "../api/interview";

vi.mock("../api/interview", async (original) => ({
  retryTemporary: (await original<typeof import("../api/interview")>())
    .retryTemporary,
  checkInterviewSpeech: vi.fn(),
  listInterviewSessions: vi.fn(),
  getStructuredContext: vi.fn(),
  getStructuredFeedback: vi.fn(),
  transcribeInterview: vi.fn(),
  createInterviewSession: vi.fn(),
  finishInterviewSession: vi.fn(),
  submitInterviewAnswer: vi.fn(),
  correctInterviewTranscript: vi.fn(),
  evaluateInterview: vi.fn(),
}));
vi.mock("./InterviewRecorder", () => ({
  MAX_ANSWER_SECONDS: 120,
  InterviewRecorder: ({
    questionText,
    onFile,
    onLiveFile,
    onLiveTranscript,
    startDelay,
  }: {
    questionText: string;
    onFile: (file: File) => void;
    onLiveFile: (file: File) => Promise<string | null>;
    onLiveTranscript: (settled: string, changing: string) => void;
    startDelay: number;
  }) => (
    <div>
      <p>Spoken: {questionText}</p>
      <p>Start delay: {startDelay}</p>
      <button
        type="button"
        onClick={() =>
          void onLiveFile(new File(["preview"], "preview.wav")).then((text) =>
            onLiveTranscript("", text ?? ""),
          )
        }
      >
        Preview test answer
      </button>
      <button
        type="button"
        onClick={() => onFile(new File(["audio"], "answer.wav"))}
      >
        Finish test answer
      </button>
    </div>
  ),
}));

const stages: StructuredStage[] = [
  "introduction",
  "introduction_followup",
  "project",
  "project_followup",
  "technical",
  "technical_followup",
  "final",
  "final_followup",
];

/** A small stand-in for the server, which owns questions, order and saved answers. */
let saved: StructuredTurn[];
let questions: string[];
const view = (status: InterviewSession["status"]): InterviewSession => ({
  session_id: "interview_test",
  role_name: "Backend Developer",
  status,
  turns: [...saved],
  current:
    status === "in_progress"
      ? {
          stage: stages[saved.length]!,
          question: questions[saved.length]!,
          round_index: Math.floor(saved.length / 2) + 1,
          total_rounds: 4,
          round_title: "Round",
          focus: null,
        }
      : null,
  created_at: "2026-01-01",
  updated_at: "2026-01-01",
});
const store = (index: number, answer: string) => {
  if (index === saved.length)
    saved.push({ stage: stages[index]!, question: questions[index]!, answer });
};

beforeEach(() => {
  vi.resetAllMocks();
  saved = [];
  vi.mocked(checkInterviewSpeech).mockResolvedValue();
  vi.mocked(listInterviewSessions).mockResolvedValue([]);
  questions = stages.map((_, index) => `Question ${index + 1}?`);
  vi.mocked(createInterviewSession).mockImplementation(async () =>
    view("in_progress"),
  );
  vi.mocked(submitInterviewAnswer).mockImplementation(
    async (_token, _id, index, answer) => {
      store(index, answer);
      return view(saved.length === stages.length ? "completed" : "in_progress");
    },
  );
  vi.mocked(finishInterviewSession).mockImplementation(
    async (_token, _id, last) => {
      if (last) store(last.turn_index, last.answer);
      return view("ended_early");
    },
  );
  vi.mocked(getStructuredFeedback).mockResolvedValue({
    model: "qwen2.5:1.5b",
    categories: [
      {
        key: "introduction",
        label: "Self-introduction",
        basis: "Transcript-based practice estimate",
        score: 8,
        evidence: "A spoken answer",
        recommendation: "Keep sharing concrete examples.",
      },
    ],
    readiness: {
      overall_score: 8.0,
      overall_percent: 80,
      level: "Interview-ready",
      summary: "Strong clarity across completed rounds.",
      rounds_completed: 4,
      total_rounds: 4,
      strengths: ["Self-introduction"],
      focus_areas: [],
    },
  });
});

it("saves completed answers when the interview ends early", async () => {
  vi.mocked(getStructuredContext).mockResolvedValue({
    role_id: "role_backend",
    role_name: "Backend",
    resume_id: "resume_" + "a".repeat(32),
    resume_name: "resume.pdf",
    project_excerpt: "",
    confirmed_skills: [],
    role_skills: [],
  });
  questions = ["Introduce yourself?", "Why backend?"];
  vi.mocked(transcribeInterview).mockResolvedValue("I enjoy building APIs.");
  render(
    <StructuredInterview
      token="token"
      displayName="Kumaraswamy"
      onClose={vi.fn()}
      onSinglePractice={vi.fn()}
    />,
  );
  await screen.findByText("Backend");
  fireEvent.click(
    screen.getByLabelText(
      /Use this role and resume context for this local interview/,
    ),
  );
  fireEvent.change(screen.getByLabelText(/Names and terms for transcription/), {
    target: { value: "Tablex, Zeta Global" },
  });
  fireEvent.click(
    screen.getByRole("button", { name: /Start structured interview/ }),
  );
  await screen.findByText(
    "Spoken: Hello, Kumaraswamy. I'm your AI interviewer for this session. Take your time and feel free to speak naturally. Introduce yourself?",
  );
  expect(screen.getByText("Start delay: 450")).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Finish test answer" }));
  await waitFor(() =>
    expect(transcribeInterview).toHaveBeenCalledWith(
      "token",
      expect.any(File),
      "Kumaraswamy, Tablex, Zeta Global",
    ),
  );
  await screen.findByText("Spoken: Why backend?");
  expect(screen.getByText("Start delay: 0")).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "End interview" }));
  fireEvent.click(screen.getByRole("button", { name: "End and view results" }));
  await screen.findByRole("heading", {
    name: /Your interview, in perspective/,
  });
  expect(submitInterviewAnswer).toHaveBeenCalledWith(
    "token",
    "interview_test",
    0,
    "I enjoy building APIs.",
  );
  expect(finishInterviewSession).toHaveBeenCalledWith(
    "token",
    "interview_test",
    undefined,
  );
  expect(
    screen.getByDisplayValue("I enjoy building APIs."),
  ).toBeInTheDocument();
});

it("uses the selected role and resume and advances through every voice round", async () => {
  vi.mocked(getStructuredContext).mockResolvedValue({
    role_id: "role_backend",
    role_name: "Backend Developer",
    resume_id: "resume_" + "a".repeat(32),
    resume_name: "resume.pdf",
    project_excerpt: "Built a database API",
    confirmed_skills: ["Python"],
    role_skills: ["SQL"],
  });
  vi.mocked(transcribeInterview).mockResolvedValue("A spoken answer");
  render(
    <StructuredInterview
      token="token"
      onClose={vi.fn()}
      onSinglePractice={vi.fn()}
    />,
  );
  expect(await screen.findByText("Backend Developer")).toBeInTheDocument();
  expect(screen.getByText("Built a database API")).toBeInTheDocument();
  const start = screen.getByRole("button", {
    name: /Start structured interview/,
  });
  expect(start).toBeDisabled();
  fireEvent.change(screen.getByLabelText("Final round"), {
    target: { value: "ai" },
  });
  fireEvent.click(
    screen.getByLabelText(
      /Use this role and resume context for this local interview/,
    ),
  );
  fireEvent.click(start);
  const expectedSpoken = (index: number) => {
    if (index === 1)
      return "Spoken: Hello. I'm your AI interviewer for this session. Take your time and feel free to speak naturally. Question 1?";
    if (index === 3)
      return "Spoken: Let's talk about your project experience. Question 3?";
    if (index === 5)
      return "Spoken: Now let's cover technical concepts for Backend Developer. Question 5?";
    if (index === 7) return "Spoken: For our final round: Question 7?";
    return `Spoken: Question ${index}?`;
  };
  for (let index = 1; index <= 8; index++) {
    await screen.findByText(expectedSpoken(index));
    fireEvent.click(screen.getByRole("button", { name: "Finish test answer" }));
  }
  expect(
    await screen.findByRole("heading", {
      name: /Your interview, in perspective/,
    }),
  ).toBeInTheDocument();
  expect(await screen.findByText("8.0")).toBeInTheDocument();
  expect(screen.getByText(/Interview-ready/)).toBeInTheDocument();
  expect(
    screen.queryByRole("button", { name: /Explore research feedback/ }),
  ).not.toBeInTheDocument();
  expect(vi.mocked(createInterviewSession).mock.calls[0]?.[2]).toBe("ai");
  expect(submitInterviewAnswer).toHaveBeenCalledTimes(8);
  expect(finishInterviewSession).not.toHaveBeenCalled();
  expect(getStructuredFeedback).toHaveBeenCalledWith(
    "token",
    "interview_test",
    false,
    expect.any(AbortSignal),
  );
});

it("shows the live preview and uses the finalized transcript for the next question", async () => {
  vi.mocked(getStructuredContext).mockResolvedValue({
    role_id: "role_backend",
    role_name: "Backend Developer",
    resume_id: "resume_" + "a".repeat(32),
    resume_name: "resume.pdf",
    project_excerpt: "Built an API",
    confirmed_skills: [],
    role_skills: [],
  });
  questions = ["Tell me about yourself?", "What did you build?"];
  vi.mocked(transcribeInterview)
    .mockResolvedValueOnce("I built an API")
    .mockResolvedValueOnce("I built an API with Python");
  render(
    <StructuredInterview
      token="token"
      onClose={vi.fn()}
      onSinglePractice={vi.fn()}
    />,
  );
  await screen.findByText("Backend Developer");
  fireEvent.click(
    screen.getByLabelText(
      /Use this role and resume context for this local interview/,
    ),
  );
  fireEvent.click(
    screen.getByRole("button", { name: /Start structured interview/ }),
  );
  await screen.findByText(
    "Spoken: Hello. I'm your AI interviewer for this session. Take your time and feel free to speak naturally. Tell me about yourself?",
  );
  fireEvent.click(screen.getByRole("button", { name: "Preview test answer" }));
  expect(await screen.findByText("I built an API")).toBeInTheDocument();
  expect(transcribeInterview).toHaveBeenCalledWith(
    "token",
    expect.any(File),
    "",
    "preview",
  );
  fireEvent.click(screen.getByRole("button", { name: "Finish test answer" }));
  await screen.findByText("Spoken: What did you build?");
  expect(vi.mocked(submitInterviewAnswer).mock.calls[0]?.[3]).toBe(
    "I built an API with Python",
  );
});

it("keeps the completed answer when generation fails and retries without duplicating it", async () => {
  vi.mocked(getStructuredContext).mockResolvedValue({
    role_id: "role_backend",
    role_name: "Backend Developer",
    resume_id: "resume_" + "a".repeat(32),
    resume_name: "resume.pdf",
    project_excerpt: "",
    confirmed_skills: [],
    role_skills: [],
  });
  vi.mocked(transcribeInterview).mockResolvedValue("My introduction");
  questions = ["Introduce yourself?", "Why this role?"];
  // The server saved the answer, then the model failed.
  vi.mocked(submitInterviewAnswer).mockImplementationOnce(
    async (_token, _id, index, answer) => {
      store(index, answer);
      throw new Error("model unavailable");
    },
  );
  render(
    <StructuredInterview
      token="token"
      onClose={vi.fn()}
      onSinglePractice={vi.fn()}
    />,
  );
  await screen.findByText("Backend Developer");
  fireEvent.click(
    screen.getByLabelText(
      /Use this role and resume context for this local interview/,
    ),
  );
  fireEvent.click(
    screen.getByRole("button", { name: /Start structured interview/ }),
  );
  await screen.findByText(
    "Spoken: Hello. I'm your AI interviewer for this session. Take your time and feel free to speak naturally. Introduce yourself?",
  );
  fireEvent.click(screen.getByRole("button", { name: "Finish test answer" }));
  fireEvent.click(
    await screen.findByRole("button", { name: "Retry next question" }),
  );
  expect(await screen.findByText("Spoken: Why this role?")).toBeInTheDocument();
  const calls = vi.mocked(submitInterviewAnswer).mock.calls;
  expect(calls).toHaveLength(2);
  expect(calls[1]).toEqual(calls[0]);
  expect(screen.getByText("My introduction")).toBeInTheDocument();
});

const context = {
  role_id: "role_backend",
  role_name: "Backend Developer",
  resume_id: "resume_" + "a".repeat(32),
  resume_name: "resume.pdf",
  project_excerpt: "",
  confirmed_skills: [],
  role_skills: [],
};

async function begin(option?: string) {
  vi.mocked(getStructuredContext).mockResolvedValue(context);
  render(
    <StructuredInterview
      token="token"
      onClose={vi.fn()}
      onSinglePractice={vi.fn()}
    />,
  );
  await screen.findByText("Backend Developer");
  if (option)
    fireEvent.click(
      await screen.findByRole("checkbox", { name: new RegExp(option) }),
    );
  fireEvent.click(screen.getByLabelText(/Use this role and resume context/));
  fireEvent.click(
    screen.getByRole("button", { name: /Start structured interview/ }),
  );
}

it("keeps a recording that could not be transcribed and tries it again", async () => {
  vi.mocked(transcribeInterview)
    .mockRejectedValueOnce(new ApiError("INTERVIEW_UNAVAILABLE", "down"))
    .mockResolvedValueOnce("I build APIs");
  await begin();
  fireEvent.click(
    await screen.findByRole("button", { name: "Finish test answer" }),
  );
  fireEvent.click(
    await screen.findByRole("button", { name: "Try transcribing again" }),
  );
  await screen.findByText("Spoken: Question 2?");
  const calls = vi.mocked(transcribeInterview).mock.calls;
  expect(calls).toHaveLength(2);
  expect(calls[1]![1]).toBe(calls[0]![1]);
  expect(vi.mocked(submitInterviewAnswer).mock.calls[0]?.[3]).toBe(
    "I build APIs",
  );
});

it("lets the answer be corrected before the next question is chosen", async () => {
  vi.mocked(transcribeInterview).mockResolvedValue("I use pie thon");
  await begin("Let me check each answer");
  fireEvent.click(
    await screen.findByRole("button", { name: "Finish test answer" }),
  );
  const field = await screen.findByLabelText("Check your answer");
  expect(field).toHaveValue("I use pie thon");
  expect(submitInterviewAnswer).not.toHaveBeenCalled();
  fireEvent.change(field, { target: { value: "I use Python" } });
  fireEvent.click(screen.getByRole("button", { name: "Send answer" }));
  await screen.findByText("Spoken: Question 2?");
  expect(vi.mocked(submitInterviewAnswer).mock.calls[0]?.[3]).toBe(
    "I use Python",
  );
});

it("falls back to typed answers when speech recognition is unavailable", async () => {
  vi.mocked(checkInterviewSpeech).mockRejectedValue(new Error("down"));
  vi.mocked(getStructuredContext).mockResolvedValue(context);
  await begin();
  const field = await screen.findByLabelText("Type your answer");
  expect(screen.queryByText(/Spoken:/)).not.toBeInTheDocument();
  fireEvent.change(field, { target: { value: "My typed answer" } });
  fireEvent.click(screen.getByRole("button", { name: "Send answer" }));
  await screen.findByRole("heading", { name: "Question 2?" });
  expect(screen.getByLabelText("Type your answer")).toHaveValue("");
  expect(saved[0]?.answer).toBe("My typed answer");
});

it("continues an unfinished interview from its next question", async () => {
  store(0, "My earlier answer");
  vi.mocked(getStructuredContext).mockResolvedValue(context);
  // The answer was saved, but the page closed before the next question was ready.
  vi.mocked(listInterviewSessions).mockResolvedValue([
    { ...view("in_progress"), current: null },
  ]);
  render(
    <StructuredInterview
      token="token"
      onClose={vi.fn()}
      onSinglePractice={vi.fn()}
    />,
  );
  fireEvent.click(
    await screen.findByRole("button", { name: "Continue interview" }),
  );
  await screen.findByText("Spoken: Welcome back. Question 2?");
  expect(screen.getByText("My earlier answer")).toBeInTheDocument();
  expect(submitInterviewAnswer).toHaveBeenCalledWith(
    "token",
    "interview_test",
    0,
    "My earlier answer",
  );
  expect(createInterviewSession).not.toHaveBeenCalled();
});
