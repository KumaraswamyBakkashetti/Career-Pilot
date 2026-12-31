import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { StudentWorkspace } from "./StudentWorkspace";

afterEach(() => {
  vi.unstubAllGlobals();
  window.localStorage.clear();
  window.history.replaceState(null, "", "/");
});

const profile = (target: string | null) => ({
  student_id: "student_0123456789abcdef0123456789abcdef",
  display_name: "Synthetic Student",
  target_role_id: target,
  created_at: "2026-10-01T00:00:00Z",
  updated_at: "2026-10-01T00:00:00Z",
  version: target ? 2 : 1,
});
const resume = {
  resume_id: "resume_0123456789abcdef0123456789abcdef",
  original_filename: "synthetic.pdf",
  media_type: "application/pdf",
  size: 100,
  content_hash: "a".repeat(64),
  status: "AWAITING_CONFIRMATION",
  version: 1,
  active: true,
  duplicate: false,
  parser_version: "resume-parser-v1",
  uploaded_at: "2026-10-01T00:00:00Z",
  updated_at: "2026-10-01T00:00:00Z",
};
const evidence = {
  evidence_id: "evidence_0123456789abcdef0123456789abcdef",
  student_id: "student_0123456789abcdef0123456789abcdef",
  resume_id: resume.resume_id,
  raw_text: "Python",
  section: "PROJECTS",
  evidence_text: "Built REST APIs with Python",
  skill_id: "skill_python",
  skill_name: "Python",
  normalization_status: "EXACT",
  extraction_method: "DETERMINISTIC_ALIAS_V1",
  verification_status: "EXTRACTED",
  observed_at: "2026-10-01T00:00:00Z",
  created_at: "2026-10-01T00:00:00Z",
  updated_at: "2026-10-01T00:00:00Z",
};

it("runs the visible auth, evidence review, role and gap workflow", async () => {
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
      const url = String(input);
      const method = init?.method ?? "GET";
      let body: unknown;
      let status = 200;
      if (url.endsWith("/auth/register")) {
        body = {
          access_token: "signed-token",
          token_type: "bearer",
          expires_in: 3600,
        };
        status = 201;
      } else if (url.endsWith("/student/profile") && method === "GET") {
        body = profile(null);
      } else if (url.endsWith("/student/profile") && method === "PUT") {
        body = profile("role_backend_developer");
      } else if (url.endsWith("/interview/questions")) {
        body = [
          { id: "sql_index", domain: "SQL", question: "What is an index?" },
        ];
      } else if (url.endsWith("/interview/structured/context")) {
        body = {
          role_id: "role_backend_developer",
          role_name: "Backend Developer",
          resume_id: "resume_0123456789abcdef0123456789abcdef",
          resume_name: "synthetic.pdf",
          project_excerpt: "",
          confirmed_skills: [],
          role_skills: [],
        };
      } else if (url.includes("/knowledge/roles")) {
        body = {
          items: [
            {
              id: "role_backend_developer",
              kind: "Role",
              name: "Backend Developer",
              description: "Backend role",
            },
          ],
          limit: 50,
          offset: 0,
        };
      } else if (url.includes("/knowledge/skills")) {
        body = {
          items: [
            {
              id: "skill_python",
              kind: "Skill",
              name: "Python",
              description: "Python language",
            },
          ],
          limit: 100,
          offset: 0,
        };
      } else if (url.endsWith("/student/resumes") && method === "POST") {
        body = resume;
      } else if (url.includes("/student/resumes/") && method === "DELETE") {
        status = 204;
      } else if (url.endsWith("/student/resumes")) {
        body = [resume];
      } else if (url.includes("/evidence/") && method === "PUT") {
        body = { ...evidence, verification_status: "CONFIRMED" };
      } else if (url.endsWith("/evidence")) {
        body = [evidence];
      } else if (url.endsWith("/coaching/plan")) {
        body = {
          role_id: "role_backend_developer",
          rule_version: "priority-rules-v1",
          items: [
            {
              skill_id: "skill_python",
              skill_name: "Python",
              importance: "CORE",
              resume_status: "SUPPORTED",
              state: "NOT_TESTED",
              observations: [],
              resources: [],
            },
          ],
        };
      } else if (url.endsWith("/coaching/progress")) {
        body = { interviews: [], activity: [] };
      } else if (url.endsWith("/coaching/resources")) {
        body = [];
      } else {
        throw new Error(`Unexpected request: ${method} ${url}`);
      }
      return status === 204
        ? new Response(null, { status })
        : new Response(JSON.stringify(body), { status });
    }),
  );

  render(<StudentWorkspace />);
  fireEvent.click(screen.getByRole("button", { name: /Create an account/ }));
  fireEvent.change(screen.getByLabelText("Display name"), {
    target: { value: "Synthetic Student" },
  });
  fireEvent.change(screen.getByLabelText("Email"), {
    target: { value: "synthetic@example.test" },
  });
  fireEvent.change(screen.getByLabelText("Password"), {
    target: { value: "synthetic-test-password" },
  });
  fireEvent.click(
    screen.getByRole("button", { name: "Create private workspace" }),
  );
  expect(
    await screen.findByRole("heading", {
      name: /^Good .*, Synthetic Student!/,
    }),
  ).toBeInTheDocument();
  expect(screen.getByText("Confirmed skills")).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Your account" }));
  fireEvent.click(screen.getByRole("button", { name: "Resume & evidence" }));

  expect(screen.getByLabelText("PDF or DOCX resume")).toBeInTheDocument();
  fireEvent.click(
    await screen.findByRole("button", {
      name: "Delete synthetic.pdf version 1",
    }),
  );
  expect(
    screen.getByRole("dialog", { name: "Delete this resume?" }),
  ).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
  expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  expect(
    vi.mocked(fetch).mock.calls.some(([, init]) => init?.method === "DELETE"),
  ).toBe(false);

  const resumeTab = screen.getByRole("tab", { name: "Resume" });
  fireEvent.keyDown(resumeTab, { key: "ArrowRight" });
  expect(screen.getByRole("tab", { name: /Skills/ })).toHaveAttribute(
    "aria-selected",
    "true",
  );
  expect(
    await screen.findByText("Built REST APIs with Python"),
  ).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Confirm" }));
  await waitFor(() =>
    expect(screen.getByText("Confirmed")).toBeInTheDocument(),
  );
  fireEvent.click(screen.getByRole("button", { name: "Your account" }));
  fireEvent.click(screen.getByRole("button", { name: "My profile" }));

  fireEvent.change(screen.getByLabelText("Target role"), {
    target: { value: "role_backend_developer" },
  });
  await waitFor(() =>
    expect(screen.getByLabelText("Target role")).toHaveValue(
      "role_backend_developer",
    ),
  );
  fireEvent.click(screen.getByRole("button", { name: "Gap analysis" }));
  expect(
    await screen.findByRole("img", {
      name: "Confirmed: 1, Mentioned: 0, Not seen yet: 0",
    }),
  ).toBeInTheDocument();
  expect(
    screen.getByText(/It is confirmed on your resume/),
  ).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Mock interviews" }));
  fireEvent.click(screen.getByRole("button", { name: /^Full interview/ }));
  fireEvent.click(
    await screen.findByRole("button", {
      name: /Practice a single question instead/,
    }),
  );
  expect(
    await screen.findByRole("heading", { name: "What is an index?" }),
  ).toBeInTheDocument();
  fireEvent.click(
    screen.getByRole("button", { name: "Close interview studio" }),
  );
  expect(
    screen.queryByRole("heading", { name: "What is an index?" }),
  ).not.toBeInTheDocument();
});

it("keeps the profile visible when career knowledge is unavailable", async () => {
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: string | URL | Request) => {
      const url = String(input);
      if (url.endsWith("/auth/register"))
        return new Response(JSON.stringify({ access_token: "token" }), {
          status: 201,
        });
      if (url.endsWith("/student/profile"))
        return new Response(JSON.stringify(profile(null)));
      if (url.endsWith("/student/resumes")) return new Response("[]");
      if (url.includes("/knowledge/") || url.includes("/coaching/"))
        return new Response(
          JSON.stringify({ error: { code: "DEPENDENCY_UNAVAILABLE" } }),
          { status: 503 },
        );
      throw new Error(`Unexpected request ${url}`);
    }),
  );
  render(<StudentWorkspace />);
  fireEvent.click(screen.getByRole("button", { name: /Create an account/ }));
  fireEvent.change(screen.getByLabelText("Display name"), {
    target: { value: "Synthetic Student" },
  });
  fireEvent.change(screen.getByLabelText("Email"), {
    target: { value: "synthetic@example.test" },
  });
  fireEvent.change(screen.getByLabelText("Password"), {
    target: { value: "synthetic-test-password" },
  });
  fireEvent.click(
    screen.getByRole("button", { name: "Create private workspace" }),
  );
  expect(
    await screen.findByRole("heading", {
      name: /^Good .*, Synthetic Student!/,
    }),
  ).toBeInTheDocument();
  expect(
    await screen.findByText(/Career knowledge is unavailable right now/),
  ).toBeInTheDocument();
  expect(
    screen.getByRole("button", { name: /Start a mock interview/ }),
  ).toBeEnabled();
});

it("opens in sign-in mode and reports incorrect credentials", async () => {
  vi.stubGlobal(
    "fetch",
    vi.fn(
      async () =>
        new Response(
          JSON.stringify({ error: { code: "INVALID_CREDENTIALS" } }),
          { status: 401 },
        ),
    ),
  );
  render(<StudentWorkspace />);
  expect(
    screen.getByRole("heading", { name: "Welcome back." }),
  ).toBeInTheDocument();
  fireEvent.change(screen.getByLabelText("Email"), {
    target: { value: "person@example.test" },
  });
  fireEvent.change(screen.getByLabelText("Password"), {
    target: { value: "password" },
  });
  fireEvent.click(screen.getByRole("button", { name: "Sign in" }));
  expect(await screen.findByRole("alert")).toHaveTextContent(
    "email and password did not match",
  );
  fireEvent.click(screen.getByRole("button", { name: /Create an account/ }));
  expect(
    screen.getByRole("heading", { name: "Let's get started." }),
  ).toBeInTheDocument();
  expect(screen.getByLabelText("Display name")).toBeInTheDocument();
});
