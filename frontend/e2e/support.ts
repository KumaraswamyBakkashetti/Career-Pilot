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

const MAX_STOPS = 4;

/**
 * axe cannot judge text on a gradient, so paint each gradient in one of its own colours.
 * Returns whether any gradient has that many colours.
 */
function flattenGradients(page: Page, stop: number): Promise<boolean> {
  return page.evaluate((index) => {
    // Mixed colours are reported as color(srgb …), with channels from 0 to 1.
    const parse = (color: string) => {
      const values = (color.match(/[\d.]+(?:e-\d+)?/g) ?? []).map(Number);
      return color.startsWith("color(")
        ? values.map((value, at) => (at < 3 ? value * 255 : value))
        : values;
    };
    let found = false;
    for (const element of document.querySelectorAll<HTMLElement>("body *")) {
      const saved = element.dataset.gradient;
      const style = getComputedStyle(element);
      const image = saved ?? style.backgroundImage;
      if (!image.includes("gradient(") || image.includes("url(")) continue;
      if (saved === undefined) {
        element.dataset.gradient = image;
        element.dataset.base = style.backgroundColor;
      }
      // Layers are listed from the top, so mix them from the last one up.
      const layers = image
        .split(/(?=(?:linear|radial|conic)-gradient\()/)
        .map((layer) => layer.match(/(?:rgba?|color)\([^)]*\)/g) ?? [])
        .filter((stops) => stops.length > 0)
        .reverse();
      if (layers.some((stops) => index < stops.length)) found = true;
      const base = parse(element.dataset.base!);
      let alpha = base[3] ?? 1;
      let mixed = base.slice(0, 3);
      for (const stops of layers) {
        const [r = 0, g = 0, b = 0, a = 1] = parse(
          stops[Math.min(index, stops.length - 1)]!,
        );
        const total = a + alpha * (1 - a);
        mixed = [r, g, b].map((value, at) =>
          total ? (value * a + mixed[at]! * alpha * (1 - a)) / total : 0,
        );
        alpha = total;
      }
      element.style.setProperty("transition", "none", "important");
      element.style.setProperty("background-image", "none", "important");
      element.style.setProperty(
        "background-color",
        `rgb(${mixed.join(" ")} / ${alpha})`,
        "important",
      );
    }
    return found;
  }, stop);
}

function restoreGradients(page: Page) {
  return page.evaluate(() => {
    for (const element of document.querySelectorAll<HTMLElement>(
      "[data-gradient]",
    )) {
      for (const name of ["transition", "background-image", "background-color"])
        element.style.removeProperty(name);
      delete element.dataset.gradient;
      delete element.dataset.base;
    }
  });
}

/** WCAG 2.2 A and AA rules, and no sideways scrolling. */
export async function expectAccessible(page: Page, name: string) {
  const { violations } = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"])
    .analyze();
  for (let stop = 0; stop < MAX_STOPS; stop++) {
    if (!(await flattenGradients(page, stop))) break;
    const contrast = await new AxeBuilder({ page })
      .withRules(["color-contrast"])
      .analyze();
    violations.push(...contrast.violations);
  }
  await restoreGradients(page);
  const found = violations.flatMap((rule) =>
    rule.nodes.map(
      (node) => `${rule.id}: ${node.target.join(" ")} - ${node.failureSummary}`,
    ),
  );
  expect.soft([...new Set(found)], `${name}: accessibility`).toEqual([]);
  const overflow = await page.evaluate(
    () =>
      document.documentElement.scrollWidth -
      document.documentElement.clientWidth,
  );
  expect.soft(overflow, `${name}: sideways scrolling`).toBeLessThanOrEqual(0);
}
