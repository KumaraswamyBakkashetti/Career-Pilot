import { expect, test } from "@playwright/test";
import { expectAccessible, newEmail, PASSWORD, signedIn } from "./support";

test("sign-in and setup pages are accessible", async ({ page }) => {
  await page.goto("/");
  await expectAccessible(page, "sign in");
  await page.getByText("System status and career knowledge").click();
  await expect(page.getByText("All foundation services")).toBeVisible();
  await expectAccessible(page, "system status");
  await page.getByRole("button", { name: "Forgot your password?" }).click();
  await expectAccessible(page, "forgot password");
  await page.getByRole("button", { name: "Back to sign in" }).click();
  await page.getByRole("button", { name: /Create an account/ }).click();
  await expectAccessible(page, "create account");

  await page.getByLabel("Display name").fill("Asha Rao");
  await page.getByLabel("Email").fill(newEmail());
  await page.getByLabel("Password", { exact: true }).fill(PASSWORD);
  await page.getByRole("button", { name: "Create private workspace" }).click();
  await page.getByRole("checkbox", { name: /Backend Developer/ }).check();
  await expectAccessible(page, "setup, role");
  await page.getByRole("button", { name: "Continue" }).click();
  await expectAccessible(page, "setup, photo");
  await page.getByRole("button", { name: "Skip for now" }).click();
  await expectAccessible(page, "setup, resume");
});

test("workspace pages are accessible", async ({ page }) => {
  await signedIn(page, { resume: true });
  await page.goto("/");
  await expect(page.getByText("Confirmed items")).toBeVisible();
  await expectAccessible(page, "dashboard");

  await page.goto("/#profile");
  await page.reload();
  await expect(page.getByText("resume.pdf")).toBeVisible();
  await expectAccessible(page, "profile, resume");
  await page.getByRole("button", { name: /^Delete resume.pdf/ }).click();
  await expectAccessible(page, "delete dialog");
  await page.getByRole("button", { name: "Cancel" }).click();
  await page.getByRole("tab", { name: /Skills/ }).click();
  const unknown = page
    .getByRole("listitem")
    .filter({ has: page.getByLabel(/Which skill is/) });
  const confirm = unknown.getByRole("button", { name: "Confirm", exact: true });
  await expect(confirm).toBeDisabled();
  await page.getByLabel(/Which skill is/).selectOption({ label: "Python" });
  await confirm.click();
  await expect(page.getByText("Confirmed (1)")).toBeVisible();
  await expectAccessible(page, "profile, skills");
  await page.getByRole("tab", { name: "Role fit" }).click();
  await page.getByRole("button", { name: "Compare with my skills" }).click();
  await expect(page.getByText(/\d Supported/)).toBeVisible();
  await expectAccessible(page, "profile, role fit");
  await page.getByRole("tab", { name: "Account" }).click();
  await expectAccessible(page, "profile, account");

  await page.goto("/#knowledge");
  await page.reload();
  await expect(
    page.getByRole("heading", { name: "Career knowledge", level: 1 }),
  ).toBeVisible();
  await expectAccessible(page, "career knowledge");
});

test("interview pages are accessible", async ({ page }) => {
  await signedIn(page, { resume: true });
  await page.goto("/#history");
  await expect(page.getByText("No interviews yet")).toBeVisible();
  await expectAccessible(page, "history, empty");

  await page.goto("/#interview");
  await page.reload();
  await page.getByLabel(/Type my answers instead/).check();
  await expect(page.getByText("Ready", { exact: true })).toBeVisible();
  await expectAccessible(page, "interview setup");
  await page.getByLabel(/Use this role and resume/).check();
  await page.getByRole("button", { name: /Start structured/ }).click();
  await page.getByLabel("Type your answer").fill("I build services in Python.");
  await expectAccessible(page, "interview, typing");
  await page.getByRole("button", { name: "Send answer" }).click();
  await expect(page.getByText("Question 2", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Record instead" }).click();
  await expect(page.getByTestId("live-transcript")).toBeVisible();
  await expectAccessible(page, "interview, speaking");
  await page.getByRole("button", { name: "End interview" }).click();
  await expectAccessible(page, "end dialog");
  await page.getByRole("button", { name: "End and view results" }).click();
  await expect(page.getByLabel(/verall score/)).toBeVisible({
    timeout: 30_000,
  });
  await expectAccessible(page, "results");

  await page.goto("/#history");
  await page.reload();
  await expect(
    page.getByRole("button", { name: /View results/ }),
  ).toBeVisible();
  await expectAccessible(page, "history");

  await page.goto("/#interview");
  await page.reload();
  await page.getByRole("button", { name: /Practice a single/ }).click();
  await expect(
    page.getByRole("button", { name: /^Start/ }).first(),
  ).toBeVisible();
  await expectAccessible(page, "single question practice");
});
