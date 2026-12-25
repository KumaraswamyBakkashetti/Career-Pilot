import AxeBuilder from "@axe-core/playwright";
import { expect, type Page } from "@playwright/test";

export const PASSWORD = "a-long-test-password";
export const RESUME = "e2e/fixtures/resume.pdf";
const ROLE = "role_backend_developer";

export const newEmail = () => `${crypto.randomUUID()}@example.test`;

/** An account that finished setup, already signed in for this page. */
export async function signedIn(page: Page, { resume = false } = {}) {
  const email = newEmail();
  const headers = { "X-Request-ID": "browser-test" };
  const created = await page.request.post("/api/v1/auth/register", {
    data: { email, password: PASSWORD, display_name: "Asha Rao" },
  });
  expect(created.status()).toBe(201);
  const saved = await page.request.put("/api/v1/student/onboarding", {
    headers,
    data: { interested_role_ids: [ROLE], primary_role_id: ROLE },
  });
  expect(saved.status(), await saved.text()).toBe(200);
  if (resume) {
    const { readFile } = await import("node:fs/promises");
    const uploaded = await page.request.post("/api/v1/student/resumes", {
      headers,
      multipart: {
        file: {
          name: "resume.pdf",
          mimeType: "application/pdf",
          buffer: await readFile(RESUME),
        },
      },
    });
    expect(uploaded.status()).toBe(200);
    const { resume_id } = await uploaded.json();
    const processed = await page.request.post(
      `/api/v1/student/resumes/${resume_id}/process`,
      { headers },
    );
    expect(processed.status()).toBe(200);
  }
  await page.addInitScript(() =>
    localStorage.setItem("careerpilot.session", "1"),
  );
  return email;
}

/** WCAG 2.2 A and AA rules, and no sideways scrolling. */
export async function expectAccessible(page: Page, name: string) {
  const { violations } = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"])
    .analyze();
  const found = violations.flatMap((rule) =>
    rule.nodes.map(
      (node) => `${rule.id}: ${node.target.join(" ")} - ${node.failureSummary}`,
    ),
  );
  expect.soft(found, `${name}: accessibility`).toEqual([]);
  const overflow = await page.evaluate(
    () =>
      document.documentElement.scrollWidth -
      document.documentElement.clientWidth,
  );
  expect.soft(overflow, `${name}: sideways scrolling`).toBeLessThanOrEqual(0);
}
