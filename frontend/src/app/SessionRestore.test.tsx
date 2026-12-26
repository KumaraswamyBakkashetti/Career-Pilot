import { render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { StudentWorkspace } from "./StudentWorkspace";

const HINT = "careerpilot.session";
afterEach(() => vi.unstubAllGlobals());

it("restores a cookie session without putting a credential in the page", async () => {
  window.localStorage.setItem(HINT, "1");
  const fetchMock = vi.fn(async (input: string, init: RequestInit) => {
    expect(init.credentials).toBe("same-origin");
    expect(init.headers).not.toHaveProperty("Authorization");
    if (input.endsWith("/student/profile"))
      return new Response(
        JSON.stringify({
          student_id: "student_0123456789abcdef0123456789abcdef",
          display_name: "Returning Student",
          target_role_id: null,
          created_at: "2026-10-01T00:00:00Z",
          updated_at: "2026-10-01T00:00:00Z",
          version: 1,
        }),
      );
    if (input.endsWith("/student/resumes")) return new Response("[]");
    return new Response(JSON.stringify({ items: [], limit: 100, offset: 0 }));
  });
  vi.stubGlobal("fetch", fetchMock);
  render(<StudentWorkspace />);
  expect(screen.getByText("Restoring your workspace…")).toBeInTheDocument();
  expect(
    await screen.findByRole("heading", {
      name: /^Good .*, Returning Student!/,
    }),
  ).toBeInTheDocument();
});

it("returns to sign in when the saved session has expired", async () => {
  window.localStorage.setItem(HINT, "1");
  vi.stubGlobal(
    "fetch",
    vi.fn(
      async () =>
        new Response(
          JSON.stringify({ error: { code: "AUTHENTICATION_REQUIRED" } }),
          { status: 401 },
        ),
    ),
  );
  render(<StudentWorkspace />);
  expect(
    await screen.findByRole("heading", { name: "Welcome back." }),
  ).toBeInTheDocument();
  await waitFor(() => expect(window.localStorage.getItem(HINT)).toBeNull());
});
