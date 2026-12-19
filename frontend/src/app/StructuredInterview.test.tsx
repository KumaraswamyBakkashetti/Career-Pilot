import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";
import { StructuredInterview } from "./StructuredInterview";
import {
  getStructuredContext,
  getStructuredFeedback,
  getStructuredNext,
  transcribeInterview,
  createInterviewSession,
  saveInterviewSession,
  type StructuredStage,
} from "../api/interview";

vi.mock("../api/interview", () => ({
  getStructuredContext: vi.fn(),
  getStructuredFeedback: vi.fn(),
  getStructuredNext: vi.fn(),
  transcribeInterview: vi.fn(),
  createInterviewSession: vi.fn(),
  saveInterviewSession: vi.fn(),
  evaluateInterview: vi.fn(),
}));
vi.mock("./InterviewRecorder", () => ({
  InterviewRecorder: ({
    questionText,
    onFile,
    onLiveFile,
    startDelay,
  }: {
    questionText: string;
    onFile: (file: File) => void;
    onLiveFile: (file: File) => Promise<void>;
    startDelay: number;
  }) => (
    <div>
      <p>Spoken: {questionText}</p>
      <p>Start delay: {startDelay}</p>
      <button
        type="button"
        onClick={() => void onLiveFile(new File(["preview"], "preview.wav"))}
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

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(createInterviewSession).mockResolvedValue({
    session_id: "interview_test",
    role_name: "Backend",
    status: "in_progress",
    turns: [],
    created_at: "2026-01-01",
    updated_at: "2026-01-01",
  });
  vi.mocked(saveInterviewSession).mockResolvedValue({
    session_id: "interview_test",
    role_name: "Backend",
    status: "in_progress",
    turns: [],
    created_at: "2026-01-01",
    updated_at: "2026-01-01",
  });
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
  vi.mocked(getStructuredNext)
    .mockResolvedValueOnce({
      done: false,
      stage: "introduction",
      question: "Introduce yourself?",
    })
    .mockResolvedValueOnce({
      done: false,
      stage: "introduction_followup",
      question: "Why backend?",
    });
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
  fireEvent.click(
    screen.getByRole("button", { name: /End interview & view results/ }),
  );
  await screen.findByRole("heading", {
    name: /Your interview, in perspective/,
  });
  expect(saveInterviewSession).toHaveBeenLastCalledWith(
    "token",
    "interview_test",
    "ended_early",
    [
      {
        stage: "introduction",
        question:
          "Hello, Kumaraswamy. I'm your AI interviewer for this session. Take your time and feel free to speak naturally. Introduce yourself?",
        answer: "I enjoy building APIs.",
      },
    ],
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
  vi.mocked(getStructuredNext).mockImplementation(
    async (_token, _context, _round, history) =>
      history.length === stages.length
        ? { done: true, stage: null, question: null }
        : {
            done: false,
            stage: stages[history.length]!,
            question: `Question ${history.length + 1}?`,
          },
  );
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
  await waitFor(() =>
    expect(vi.mocked(getStructuredNext)).toHaveBeenCalledTimes(9),
  );
  const last = vi.mocked(getStructuredNext).mock.calls.at(-1)!;
  expect(last[2]).toBe("ai");
  expect(last[3].map((turn) => turn.stage)).toEqual(stages);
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
  vi.mocked(getStructuredNext)
    .mockResolvedValueOnce({
      done: false,
      stage: "introduction",
      question: "Tell me about yourself?",
    })
    .mockResolvedValueOnce({
      done: false,
      stage: "introduction_followup",
      question: "What did you build?",
    });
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
  expect(vi.mocked(getStructuredNext).mock.calls[1]?.[3][0]?.answer).toBe(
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
  vi.mocked(getStructuredNext)
    .mockResolvedValueOnce({
      done: false,
      stage: "introduction",
      question: "Introduce yourself?",
    })
    .mockRejectedValueOnce(new Error("model unavailable"))
    .mockResolvedValueOnce({
      done: false,
      stage: "introduction_followup",
      question: "Why this role?",
    });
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
  expect(
    await screen.findByText("Spoken: Why this role?"),
  ).toBeInTheDocument();
  const calls = vi.mocked(getStructuredNext).mock.calls;
  expect(calls[1]?.[3]).toHaveLength(1);
  expect(calls[2]?.[3]).toHaveLength(1);
  expect(screen.getByText("My introduction")).toBeInTheDocument();
});
