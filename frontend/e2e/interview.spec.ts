import { expect, test, type Page } from "@playwright/test";
import { expectAccessible, signedIn } from "./support";

async function startInterview(page: Page, typing: boolean) {
  await signedIn(page, { resume: true });
  await page.goto("/#interview");
  await expect(page.getByText("Speech recognition")).toBeVisible();
  if (typing) await page.getByLabel(/Type my answers instead/).check();
  else await page.getByLabel(/Read questions aloud/).uncheck();
  await page.getByLabel(/Use this role and resume/).check();
  await page.getByRole("button", { name: /Start structured/ }).click();
  await expect(
    page.getByRole("heading", { name: /Could you introduce yourself/ }),
  ).toBeVisible();
}

test("a typed interview runs to scored results and stays in history", async ({
  page,
}) => {
  await startInterview(page, true);
  const results = page.getByRole("heading", { name: "Your results" });
  const answer = page.getByLabel("Type your answer");
  for (let turn = 1; turn <= 8; turn++) {
    await expect(
      page.getByText(`Question ${turn}`, { exact: true }),
    ).toBeVisible();
    await answer.fill(`Answer ${turn}: I built this in Python and tested it.`);
    await page.getByRole("button", { name: "Send answer" }).click();
    // Leaving and coming back must continue at the same question.
    if (turn === 3) {
      await expect(page.getByText("Question 4", { exact: true })).toBeVisible();
      await page.reload();
      await page.getByLabel(/Type my answers instead/).check();
      await page.getByRole("button", { name: "Continue interview" }).click();
    }
  }
  await expect(results).toBeVisible();
  await expect(page.getByLabel(/verall score/)).toBeVisible({
    timeout: 30_000,
  });
  await expect(page.getByText("Not found").first()).toBeVisible();

  await page.getByRole("button", { name: "Close results" }).click();
  await page.goto("/#history");
  await page.reload();
  await page.getByRole("button", { name: /View results/ }).click();
  await expect(page.getByText(/Answer 8: I built/)).toBeVisible();
});

test("an interview result changes what to practise next", async ({ page }) => {
  await signedIn(page, { resume: true });
  await page.goto("/");
  const plan = page.getByRole("region", { name: "What to practise next" });
  await expect(plan.getByText("Not tested yet").first()).toBeVisible();
  await plan.getByRole("button", { name: "Practise HTTP" }).click();

  await expect(page.getByLabel("Skill for the technical round")).toHaveValue(
    "skill_http",
  );
  await page.getByLabel(/Type my answers instead/).check();
  await page.getByLabel(/Use this role and resume/).check();
  await page.getByRole("button", { name: /Start structured/ }).click();
  const answer = page.getByLabel("Type your answer");
  for (let turn = 1; turn <= 5; turn++) {
    await expect(
      page.getByText(`Question ${turn}`, { exact: true }),
    ).toBeVisible();
    if (turn === 5)
      await expect(
        page.getByRole("heading", { name: /HTTP method to be idempotent/ }),
      ).toBeVisible();
    await answer.fill(`Answer ${turn}: I built this in Python and tested it.`);
    await page.getByRole("button", { name: "Send answer" }).click();
  }
  await expect(page.getByText("Question 6", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "End interview" }).click();
  await page.getByRole("button", { name: "End and view results" }).click();
  await expect(page.getByText(/tested HTTP: 3 of 4 checks/)).toBeVisible({
    timeout: 30_000,
  });
  await expectAccessible(page, "results with a practice plan");

  // Back on the dashboard, the tested skill has made room for one that is still unknown.
  await page.getByRole("button", { name: "Close results" }).click();
  await expect(plan.getByRole("button", { name: /^Practise / })).toHaveCount(3);
  await expect(plan.getByRole("button", { name: "Practise HTTP" })).toHaveCount(
    0,
  );
});

test("a spoken answer is heard, finished by a pause and written down", async ({
  page,
}) => {
  await startInterview(page, false);
  await expect(page.getByText(/Finishing in \ds/)).toBeVisible({
    timeout: 20_000,
  });
  await expect(page.getByText("Question 2", { exact: true })).toBeVisible({
    timeout: 20_000,
  });
  // On a phone the conversation is further down the page, but it is there.
  await expect(page.locator(".iv-said")).toContainText("order service");
});
