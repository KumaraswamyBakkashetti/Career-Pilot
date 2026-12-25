import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { StudentWorkspace } from "./StudentWorkspace";

const TOKEN = "t".repeat(43);
const student = (digit: string) => `student_${digit.repeat(32)}`;
type Reply = [status: number, body: unknown];
const failure = (status: number, code: string): Reply => [
  status,
  { error: { code } },
];
let replies: Record<string, Reply>;
const sent: { route: string; body: unknown }[] = [];

beforeEach(() => {
  sent.length = 0;
  replies = {
    "GET /student/profile": [
      200,
      {
        student_id: student("1"),
        display_name: "Asha",
        target_role_id: null,
        version: 1,
      },
    ],
    "GET /student/resumes": [200, []],
    "GET /knowledge/roles": [200, { items: [], limit: 50, offset: 0 }],
    "GET /knowledge/skills": [200, { items: [], limit: 50, offset: 0 }],
    "POST /auth/token": [200, { access_token: "x" }],
    "POST /auth/logout": [200, {}],
  };
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: string, init: RequestInit) => {
      const path = input.replace("/api/v1", "").split("?")[0];
      const route = `${init.method} ${path}`;
      sent.push({
        route,
        body: init.body ? JSON.parse(String(init.body)) : null,
      });
      const [status, body] = replies[route] ?? failure(404, "NOT_FOUND");
      return new Response(JSON.stringify(body), { status });
    }),
  );
});
afterEach(() => {
  vi.unstubAllGlobals();
  window.localStorage.clear();
  window.history.replaceState(null, "", "/");
});

const type = (label: string, value: string) =>
  fireEvent.change(screen.getByLabelText(label), { target: { value } });
const press = (name: string | RegExp) =>
  fireEvent.click(screen.getByRole("button", { name }));
const signedIn = async (hash = "#profile") => {
  window.localStorage.setItem("careerpilot.session", "1");
  window.history.replaceState(null, "", `/${hash}`);
  render(<StudentWorkspace />);
  await screen.findByText("Welcome back, Asha");
};

it("asks for a reset link without saying whether the account exists", async () => {
  replies["POST /auth/password/forgot"] = [202, { status: "accepted" }];
  render(<StudentWorkspace />);
  press("Forgot your password?");
  type("Email", "asha@example.test");
  press("Send reset link");
  expect(await screen.findByRole("status")).toHaveTextContent(
    "If asha@example.test has an account",
  );
});

it("uses a reset link, removes it from the address and signs in", async () => {
  window.history.replaceState(null, "", `/#reset=${TOKEN}`);
  replies["POST /auth/password/reset"] = failure(400, "RESET_LINK_INVALID");
  render(<StudentWorkspace />);
  expect(window.location.href).not.toContain(TOKEN);
  type("New password", "a-brand-new-password");
  press("Save and sign in");
  expect(await screen.findByRole("alert")).toHaveTextContent("used already");
  replies["POST /auth/password/reset"] = [200, { access_token: "x" }];
  press("Save and sign in");
  expect(await screen.findByText("Welcome back, Asha")).toBeInTheDocument();
  expect(sent).toContainEqual({
    route: "POST /auth/password/reset",
    body: { token: TOKEN, new_password: "a-brand-new-password" },
  });
});

it("changes the password from the profile", async () => {
  await signedIn();
  fireEvent.click(screen.getByRole("tab", { name: "Account" }));
  replies["PUT /auth/password"] = failure(401, "INVALID_CREDENTIALS");
  type("Current password", "wrong");
  type("New password", "a-brand-new-password");
  press("Change password");
  expect(await screen.findByRole("alert")).toHaveTextContent(
    "current password is not correct",
  );
  expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  replies["PUT /auth/password"] = [200, { access_token: "x" }];
  press("Change password");
  expect(await screen.findByText("Your password was changed.")).toBeVisible();
  expect(screen.getByLabelText("New password")).toHaveValue("");
});

it("signs in again over the page when the session ends", async () => {
  await signedIn();
  fireEvent.click(screen.getByRole("tab", { name: "Account" }));
  replies["PUT /auth/password"] = failure(401, "AUTHENTICATION_REQUIRED");
  type("Current password", "old");
  type("New password", "still-typed-in-here");
  press("Change password");
  const dialog = await screen.findByRole("dialog", {
    name: "Sign in to continue",
  });
  const field = (label: string) =>
    [...dialog.querySelectorAll("label")]
      .find((item) => item.textContent === label)!
      .querySelector("input")!;
  fireEvent.change(field("Email"), { target: { value: "asha@example.test" } });
  fireEvent.change(field("Password"), { target: { value: "password" } });
  press("Sign in");
  await waitFor(() =>
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument(),
  );
  expect(screen.getByLabelText("New password")).toHaveValue(
    "still-typed-in-here",
  );
});

it("says so when signing out could not be finished", async () => {
  await signedIn("#dashboard");
  replies["POST /auth/logout"] = failure(503, "DEPENDENCY_UNAVAILABLE");
  press(/^↪/);
  expect(await screen.findByRole("alert")).toHaveTextContent(
    "could not reach the server to finish signing out",
  );
});

it("shows a password only while asked to", () => {
  render(<StudentWorkspace />);
  expect(screen.getByLabelText("Password")).toHaveAttribute("type", "password");
  press("Show password");
  expect(screen.getByLabelText("Password")).toHaveAttribute("type", "text");
});
