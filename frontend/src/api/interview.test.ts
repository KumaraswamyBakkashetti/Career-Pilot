import { afterEach, expect, it, vi } from "vitest";
import { ApiClient } from "./client";
import { getStructuredFeedback } from "./interview";

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const reply = (feedback: unknown, status = 200) =>
  new Response(JSON.stringify({ session_id: "interview_a", feedback }), {
    status,
  });

it("waits for background feedback and returns the saved result", async () => {
  vi.useFakeTimers();
  const result = { model: "local", categories: [] };
  const fetchMock = vi
    .fn()
    .mockResolvedValueOnce(reply({ status: "queued" }, 202))
    .mockResolvedValueOnce(reply({ status: "queued" }))
    .mockResolvedValueOnce(reply({ status: "ready", result }));
  vi.stubGlobal("fetch", fetchMock);
  const pending = getStructuredFeedback("token", "interview_a");
  await vi.advanceTimersByTimeAsync(5000);
  await expect(pending).resolves.toEqual(result);
  expect(fetchMock).toHaveBeenCalledTimes(3);
  expect(fetchMock.mock.calls[1]?.[0]).toBe(
    "/api/v1/interview/sessions/interview_a",
  );
});

it("reports why background feedback failed", async () => {
  vi.stubGlobal(
    "fetch",
    vi
      .fn()
      .mockResolvedValue(
        reply({ status: "failed", error: "INTERVIEW_LLM_UNAVAILABLE" }, 202),
      ),
  );
  await expect(
    getStructuredFeedback("token", "interview_a"),
  ).rejects.toMatchObject({ code: "INTERVIEW_LLM_UNAVAILABLE" });
});

it("accepts an empty 204 response", async () => {
  vi.stubGlobal(
    "fetch",
    vi.fn().mockResolvedValue(new Response(null, { status: 204 })),
  );
  const response = await new ApiClient().send(
    "DELETE",
    "/api/v1/student/resumes/resume_a",
    undefined,
    "token",
    undefined,
    [204],
  );
  expect(response.body).toBeNull();
});
