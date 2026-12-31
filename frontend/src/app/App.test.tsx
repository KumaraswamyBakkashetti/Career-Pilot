import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { App } from "./App";

afterEach(() => vi.unstubAllGlobals());

function healthyFetch(mongo = "up", neo = "up") {
  return vi.fn((url: string) =>
    Promise.resolve(
      new Response(
        JSON.stringify(
          url.endsWith("/live")
            ? { status: "alive" }
            : {
                status: mongo === "up" && neo === "up" ? "ready" : "not_ready",
                dependencies: { mongodb: mongo, neo4j: neo },
              },
        ),
        {
          status:
            url.endsWith("/ready") && (mongo === "down" || neo === "down")
              ? 503
              : 200,
        },
      ),
    ),
  );
}

it("renders accessible loading state", () => {
  vi.stubGlobal(
    "fetch",
    vi.fn(() => new Promise(() => {})),
  );
  render(<App />);
  fireEvent.click(screen.getByText("System status and career knowledge"));
  expect(
    screen.getByRole("heading", { name: /Everything working/ }),
  ).toBeInTheDocument();
  expect(screen.getAllByRole("status")[0]).toHaveTextContent("Checking");
  expect(screen.getByRole("button", { name: /Refresh/ })).toBeDisabled();
});
it("displays successful connectivity and refreshes", async () => {
  const fetcher = healthyFetch();
  vi.stubGlobal("fetch", fetcher);
  render(<App />);
  fireEvent.click(screen.getByText("System status and career knowledge"));
  expect(
    await screen.findByText("All foundation services are available."),
  ).toBeInTheDocument();
  expect(screen.getAllByText("Available")).toHaveLength(3);
  fireEvent.click(screen.getByRole("button", { name: /Refresh/ }));
  await waitFor(() => expect(fetcher).toHaveBeenCalledTimes(5));
});
it("distinguishes dependency outage from backend outage", async () => {
  vi.stubGlobal("fetch", healthyFetch("up", "down"));
  render(<App />);
  fireEvent.click(screen.getByText("System status and career knowledge"));
  expect(await screen.findByText(/The backend is alive/)).toBeInTheDocument();
  expect(screen.getAllByText("Available")).toHaveLength(2);
  expect(screen.getByText("Unavailable")).toBeInTheDocument();
});
it("shows unreachable backend and unknown dependency state", async () => {
  vi.stubGlobal(
    "fetch",
    vi.fn().mockRejectedValue(new TypeError("private-network-error")),
  );
  render(<App />);
  fireEvent.click(screen.getByText("System status and career knowledge"));
  expect(
    await screen.findByText("The backend could not be reached."),
  ).toBeInTheDocument();
  expect(screen.getAllByText("Unknown")).toHaveLength(2);
  expect(screen.queryByText(/private-network-error/)).not.toBeInTheDocument();
  expect(screen.getByRole("button", { name: /Refresh/ })).toBeEnabled();
});

it("shows the dashboard after sign-in and restores the sign-in page on sign-out", async () => {
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: string | URL | Request) => {
      const url = String(input);
      if (url.endsWith("/auth/token"))
        return new Response(JSON.stringify({ access_token: "token" }));
      if (url.endsWith("/student/profile"))
        return new Response(
          JSON.stringify({
            student_id: "student_123",
            display_name: "Student",
            target_role_id: null,
            version: 1,
          }),
        );
      if (url.endsWith("/student/resumes")) return new Response("[]");
      if (url.includes("/knowledge/"))
        return new Response(
          JSON.stringify({ items: [], limit: 50, offset: 0 }),
        );
      if (url.endsWith("/live"))
        return new Response(JSON.stringify({ status: "alive" }));
      if (url.endsWith("/ready"))
        return new Response(
          JSON.stringify({
            status: "ready",
            dependencies: { mongodb: "up", neo4j: "up" },
          }),
        );
      throw new Error(`Unexpected request ${url}`);
    }),
  );
  render(<App />);
  fireEvent.change(screen.getByLabelText("Email"), {
    target: { value: "person@example.test" },
  });
  fireEvent.change(screen.getByLabelText("Password"), {
    target: { value: "password" },
  });
  fireEvent.click(screen.getByRole("button", { name: "Sign in" }));
  expect(
    await screen.findByRole("heading", {
      name: /^Good (morning|afternoon|evening)/,
    }),
  ).toBeInTheDocument();
  expect(
    screen.queryByText("System status and career knowledge"),
  ).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Your account" }));
  fireEvent.click(screen.getByRole("button", { name: "Sign out" }));
  expect(
    await screen.findByRole("heading", { name: "Welcome back." }),
  ).toBeInTheDocument();
});
