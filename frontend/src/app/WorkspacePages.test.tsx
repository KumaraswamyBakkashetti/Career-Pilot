import { fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { StudentWorkspace } from "./StudentWorkspace";

const ROLE = "role_backend_developer";
const entity = (id: string, kind: string, name: string) => ({
  id,
  kind,
  name,
  description: `About ${name}`,
});
const list = (...items: unknown[]) => ({ items, limit: 50, offset: 0 });
const skill = (name: string, changes: object = {}) => ({
  skill_id: `skill_${name.toLowerCase()}`,
  skill_name: name,
  importance: "CORE",
  resume_status: "UNVERIFIED",
  state: "NOT_TESTED",
  observations: [],
  resources: [],
  ...changes,
});
const interview = (id: string, percent: number | null, type = "technical") => ({
  session_id: id,
  interview_type: type,
  role_name: "Backend Developer",
  held_at: "2026-10-01T09:00:00Z",
  answers: 4,
  percent,
  rounds: percent
    ? [{ key: "technical", label: "Technical depth", score: 7 }]
    : [],
});
const guide = {
  resource_id: "resource_sql",
  name: "SQL guide",
  url: "https://www.example.test/sql",
  skills: ["SQL"],
  saved: false,
};
type Reply = [status: number, body: unknown];
let replies: Record<string, Reply>;
const sent: { route: string; body: unknown }[] = [];

beforeEach(() => {
  sent.length = 0;
  replies = {
    "GET /student/profile": [
      200,
      {
        student_id: `student_${"1".repeat(32)}`,
        display_name: "Asha",
        target_role_id: ROLE,
        version: 1,
      },
    ],
    "GET /student/resumes": [200, []],
    "GET /knowledge/roles": [
      200,
      list(entity(ROLE, "Role", "Backend Developer")),
    ],
    "GET /knowledge/skills": [200, list()],
    "GET /coaching/plan": [
      200,
      {
        role_id: ROLE,
        rule_version: "priority-rules-v1",
        items: [
          skill("SQL"),
          skill("HTTP"),
          skill("Git"),
          skill("Linux", { resume_status: "SUPPORTED" }),
          skill("Python", { state: "ANSWERED_WELL" }),
        ],
      },
    ],
    "GET /coaching/progress": [
      200,
      {
        interviews: [
          interview("b", 70),
          interview("c", null, "hr"),
          interview("a", 50),
        ],
        activity: [
          {
            kind: "INTERVIEW",
            subject: "technical",
            at: "2026-10-01T09:00:00Z",
          },
        ],
      },
    ],
    "GET /coaching/resources": [200, [guide]],
  };
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: string, init: RequestInit) => {
      const route = `${init.method} ${input.replace("/api/v1", "").split("?")[0]}`;
      sent.push({
        route,
        body: init.body ? JSON.parse(String(init.body)) : null,
      });
      const [status, body] = replies[route] ?? [
        404,
        { error: { code: "NOT_FOUND" } },
      ];
      return new Response(JSON.stringify(body), { status });
    }),
  );
});
afterEach(() => {
  vi.unstubAllGlobals();
  window.localStorage.clear();
  window.history.replaceState(null, "", "/");
});

const open = async (page: string, title: string | RegExp) => {
  window.localStorage.setItem("careerpilot.session", "1");
  window.history.replaceState(null, "", `/#${page}`);
  render(<StudentWorkspace />);
  await screen.findByRole("heading", { level: 1, name: title });
};
const press = (name: string | RegExp) =>
  fireEvent.click(screen.getByRole("button", { name }));

it("shows only real numbers on the dashboard", async () => {
  await open("dashboard", /Asha!/);
  expect(
    await screen.findByText("1 of 5 skills answered well in interviews"),
  ).toBeInTheDocument();
  expect(
    screen.getByRole("img", { name: "Latest practice score: 70 percent" }),
  ).toBeInTheDocument();
  expect(screen.getByText("+20")).toBeInTheDocument();
  expect(screen.getByText("Technical interview practised")).toBeInTheDocument();
  expect(screen.getByText("To practise SQL")).toBeInTheDocument();
  const path = screen.getByRole("region", { name: "Priority learning path" });
  expect(
    within(path).getAllByRole("button", { name: /^Practise/ }),
  ).toHaveLength(3);
});

it("says so when there is nothing to show yet", async () => {
  replies["GET /coaching/progress"] = [200, { interviews: [], activity: [] }];
  await open("analytics", "Analytics");
  expect(
    await screen.findByText(/first scored interview will start/),
  ).toBeVisible();
  expect(screen.getByText("No round has a score yet.")).toBeInTheDocument();
});

it("draws scored interviews from oldest to newest", async () => {
  await open("analytics", "Analytics");
  expect(
    await screen.findByRole("img", { name: /50 percent.*70 percent/ }),
  ).toBeInTheDocument();
  expect(screen.getByText("7.0 / 10")).toBeInTheDocument();
  expect(screen.getByText("Not scored")).toBeInTheDocument();
});

it("offers another try when the plan cannot be loaded", async () => {
  const plan = replies["GET /coaching/plan"]!;
  replies["GET /coaching/plan"] = [
    503,
    { error: { code: "DEPENDENCY_UNAVAILABLE" } },
  ];
  await open("roadmap", "Learning roadmap");
  expect(
    await screen.findByText(/practice plan could not be loaded/),
  ).toBeVisible();
  replies["GET /coaching/plan"] = plan;
  press("Try again");
  expect(
    await screen.findByRole("heading", { name: "Now" }),
  ).toBeInTheDocument();
  const groups = screen.getAllByRole("heading", { level: 2 });
  expect(groups.map((item) => item.textContent)).toEqual([
    "Now",
    "Next",
    "Answered well",
  ]);
});

it("filters the skills of the role", async () => {
  await open("gap", "Gap analysis");
  await screen.findByRole("button", { name: "Practise SQL" });
  press("Confirmed");
  expect(screen.queryByRole("button", { name: "Practise SQL" })).toBeNull();
  expect(screen.getByRole("button", { name: "Practise Linux" })).toBeVisible();
  fireEvent.change(screen.getByLabelText("Find a skill"), {
    target: { value: "x!" },
  });
  expect(screen.getByText("None of your role's skills match.")).toBeVisible();
});

it("saves a resource and says when that failed", async () => {
  await open("learning", "Learning hub");
  await screen.findByRole("link", { name: "SQL guide" });
  press("Save: SQL guide");
  expect(await screen.findByRole("alert")).toBeInTheDocument();
  replies["PUT /coaching/bookmarks/resource_sql"] = [200, { saved: true }];
  replies["GET /coaching/resources"] = [200, [{ ...guide, saved: true }]];
  press("Save: SQL guide");
  expect(
    await screen.findByRole("button", { name: "Saved: SQL guide" }),
  ).toBeVisible();
  expect(screen.queryByRole("alert")).toBeNull();
});

it("finds pages and skills, and opens the skill in the gap analysis", async () => {
  replies["GET /coaching/search"] = [
    200,
    [{ id: "skill_sql", kind: "Skill", name: "SQL", url: null }],
  ];
  await open("dashboard", /Asha!/);
  const box = screen.getByRole("searchbox", { name: /Search pages/ });
  fireEvent.change(box, { target: { value: "analy" } });
  expect(await screen.findByText("3 results")).toBeInTheDocument();
  press(/^SQL Skill/);
  expect(
    await screen.findByRole("heading", { level: 1, name: "Gap analysis" }),
  ).toBeInTheDocument();
  expect(screen.getByLabelText("Find a skill")).toHaveValue("SQL");
  expect(box).toHaveValue("");
});

it("asks the assistant and keeps the question when it fails", async () => {
  replies["POST /coaching/assistant"] = [
    503,
    { error: { code: "INTERVIEW_LLM_UNAVAILABLE" } },
  ];
  await open("dashboard", /Asha!/);
  const box = screen.getByLabelText("Ask the career assistant");
  fireEvent.change(box, { target: { value: "What about SQL?" } });
  press("Ask");
  expect(await screen.findByRole("alert")).toHaveTextContent(
    "assistant is not available",
  );
  expect(box).toHaveValue("What about SQL?");
  replies["POST /coaching/assistant"] = [
    200,
    { answer: "Practise joins.", model: "small-model" },
  ];
  press("Ask");
  expect(await screen.findByText("Practise joins.")).toBeInTheDocument();
  expect(screen.getByText("Answered by small-model")).toBeInTheDocument();
  expect(sent.at(-1)?.body).toEqual({ question: "What about SQL?" });
});

it("labels the made-up company and practises own questions", async () => {
  const role = {
    ...entity("companyrole_demo", "CompanyRole", "Demo role"),
    synthetic: true,
  };
  const company = {
    ...entity("company_demo", "Company", "Demo Labs"),
    synthetic: true,
  };
  replies["GET /knowledge/company-roles"] = [200, list(role)];
  replies["GET /knowledge/company-roles/companyrole_demo/context"] = [
    200,
    { company_role: role, company: { entity: company } },
  ];
  replies["GET /knowledge/company-roles/companyrole_demo/skills"] = [
    200,
    {
      ...list({
        entity: entity("skill_sql", "Skill", "SQL"),
        evidence: {
          assertion: { id: "a", importance: "CORE" },
          provenance: [],
          dataset_version: "v1",
        },
      }),
      entity: role,
    },
  ];
  await open("company", "Company prep");
  expect(
    await screen.findByRole("heading", { name: "Demo Labs" }),
  ).toBeVisible();
  expect(screen.getByText(/This company is made up/)).toBeVisible();
  press("Practise your own questions");
  expect(await screen.findByRole("radio", { name: /^Custom/ })).toBeChecked();
});

const reported = (text: string, kind = "dsa") => ({
  text,
  kind,
  url: "https://www.prep.test/northwind",
  published: "2026-03-01",
});
const companyGuide = {
  guide_id: "0".repeat(32),
  company: "Northwind",
  role_name: "Backend Developer",
  status: "ready",
  error: null,
  searched_at: "2026-10-01T09:00:00Z",
  findings: {
    rounds: [{ name: "Online test", pages: 2 }],
    dsa: [{ name: "Arrays", pages: 3 }],
    ai: [],
    questions: [
      ...[1, 2, 3, 4, 5, 6].map((n) => reported(`Given list ${n}, sort it.`)),
      reported("How would you deal with overfitting?", "ai"),
    ],
    sources: [1, 2, 3].map((n) => ({
      title: `Page ${n}`,
      url: `https://prep.test/${n}`,
    })),
    more: [{ title: "Member site", url: "https://www.glassdoor.com/n" }],
  },
};
const COMPANIES = "/coaching/companies";
const find = (name: string) => {
  fireEvent.change(screen.getByLabelText("Company name"), {
    target: { value: name },
  });
  press("Find interview questions");
};

it("waits for a company search and practises the chosen questions", async () => {
  const queued = { ...companyGuide, status: "queued", findings: null };
  replies[`POST ${COMPANIES}`] = [202, queued];
  replies[`GET ${COMPANIES}/${companyGuide.guide_id}`] = [200, companyGuide];
  replies["GET /interview/structured/context"] = [
    200,
    {
      role_id: ROLE,
      role_name: "Backend Developer",
      resume_id: `resume_${"1".repeat(32)}`,
      resume_name: "resume.pdf",
      project_excerpt: "",
      confirmed_skills: [],
      role_skills: [],
    },
  ];
  await open("company", "Company prep");
  find(" Northwind ");
  expect(
    await screen.findByText(/Searching the web for Northwind/),
  ).toBeVisible();
  expect(
    await screen.findByRole("heading", { name: "Northwind interviews" }),
  ).toBeVisible();
  expect(sent.find(({ route }) => route.startsWith("POST"))?.body).toEqual({
    company: "Northwind",
  });
  expect(screen.getByText(/Nothing here comes from Northwind/)).toBeVisible();
  expect(screen.getByText("3 of 3 pages")).toBeInTheDocument();
  expect(
    screen.getByText("The pages mention no AI or ML topics."),
  ).toBeVisible();
  expect(screen.getAllByText(/Mar 2026/)).toHaveLength(7);
  expect(screen.getByRole("link", { name: "Member site" })).toBeVisible();

  const practise = screen.getByRole("button", {
    name: "Practise chosen questions",
  });
  expect(practise).toBeDisabled();
  for (const n of [1, 2, 3, 4, 5])
    fireEvent.click(screen.getByLabelText(`Given list ${n}, sort it.`));
  expect(screen.getByLabelText("Given list 6, sort it.")).toBeDisabled();
  fireEvent.click(practise);
  expect(await screen.findByRole("radio", { name: /^Custom/ })).toBeChecked();
  expect(await screen.findByLabelText(/^Your questions/)).toHaveValue(
    [1, 2, 3, 4, 5].map((n) => `Given list ${n}, sort it.`).join("\n"),
  );

  // The company is still there afterwards.
  replies[`POST ${COMPANIES}`] = [202, companyGuide];
  press("Close interview studio");
  expect(
    await screen.findByRole("heading", { name: "Northwind interviews" }),
  ).toBeVisible();
});

it("says when little or nothing was found about a company", async () => {
  const nothing = { ...companyGuide.findings, sources: [], questions: [] };
  replies[`POST ${COMPANIES}`] = [
    202,
    { ...companyGuide, findings: { ...nothing, rounds: [], more: [] } },
  ];
  await open("company", "Company prep");
  find("Northwind");
  expect(await screen.findByText(/No public page about/)).toBeVisible();
  expect(screen.queryByRole("heading", { name: "DSA topics" })).toBeNull();
});

it("explains why a company search failed", async () => {
  await open("company", "Company prep");
  for (const [reply, text] of [
    [
      [503, { error: { code: "COMPANY_SEARCH_NOT_CONFIGURED" } }],
      /not set up on this server/,
    ],
    [[429, { error: { code: "RATE_LIMITED" } }], /Try again tomorrow/],
    [
      [
        202,
        { ...companyGuide, status: "failed", error: "COMPANY_SEARCH_LIMIT" },
      ],
      /used all its web searches/,
    ],
  ] as [Reply, RegExp][]) {
    replies[`POST ${COMPANIES}`] = reply;
    find("Northwind");
    expect(await screen.findByText(text)).toBeVisible();
  }
});
