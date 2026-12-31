import { expect, test, type Page } from "@playwright/test";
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

const lightColours = (page: Page) =>
  page.addInitScript(() => localStorage.setItem("careerpilot.theme", "light"));

for (const colours of ["dark", "light"])
  test(`workspace pages are accessible, ${colours}`, async ({ page }) => {
    test.slow(); // Scans more than ten pages.
    await signedIn(page, { resume: true });
    if (colours === "light") await lightColours(page);
    await page.goto("/");
    await expect(
      page.getByRole("button", { name: "Practise HTTP" }),
    ).toBeVisible();
    await expect(page.getByText(/^Resume added/)).toBeVisible();
    await expectAccessible(page, "dashboard");
    await page.getByRole("button", { name: "Your account" }).click();
    await expectAccessible(page, "account menu");
    await page.keyboard.press("Escape");
    await page.getByRole("button", { name: "Search", exact: true }).click();
    await expectAccessible(page, "all pages");
    await page.getByRole("searchbox", { name: /Search pages/ }).fill("sql");
    await expect(page.getByText(/^\d+ results$/)).toBeVisible();
    await expectAccessible(page, "search");

    await page.goto("/#resume");
    await page.reload();
    await expect(page.getByText("resume.pdf")).toBeVisible();
    await expectAccessible(page, "resume");
    await page.getByRole("button", { name: /^Delete resume.pdf/ }).click();
    await expectAccessible(page, "delete dialog");
    await page.getByRole("button", { name: "Cancel" }).click();
    await page.getByRole("tab", { name: /Skills/ }).click();
    const unknown = page
      .getByRole("listitem")
      .filter({ has: page.getByLabel(/Which skill is/) });
    const confirm = unknown.getByRole("button", {
      name: "Confirm",
      exact: true,
    });
    await expect(confirm).toBeDisabled();
    await page.getByLabel(/Which skill is/).selectOption({ label: "Python" });
    await confirm.click();
    await expect(page.getByText("Confirmed (1)")).toBeVisible();
    await expectAccessible(page, "resume, skills");

    await page.goto("/#gap");
    await page.reload();
    await expect(
      page.getByRole("img", { name: /^Confirmed: 1,/ }),
    ).toBeVisible();
    await expectAccessible(page, "gap analysis");
    await page.getByRole("tab", { name: "Explore roles" }).click();
    await expect(page.getByLabel("Role profile")).toBeVisible();
    await expectAccessible(page, "gap analysis, roles");

    await page.goto("/#learning");
    await page.reload();
    await page.getByRole("button", { name: /^Save: PostgreSQL/ }).click();
    await page.getByRole("button", { name: "Saved", exact: true }).click();
    await expect(
      page.getByRole("button", { name: /^Saved: PostgreSQL/ }),
    ).toBeVisible();
    await expectAccessible(page, "learning hub");

    for (const [hash, text] of [
      ["profile", "Choose a target role"],
      ["roadmap", "Start with these."],
      ["interviews", "You have not practised an interview yet."],
      ["company", "This company is made up"],
      ["analytics", "Your first scored interview"],
      ["settings", "Change your password"],
      ["help", "Where do my scores come from?"],
    ] as const) {
      await page.goto(`/#${hash}`);
      await page.reload();
      await expect(page.getByText(text).first()).toBeVisible();
      await expectAccessible(page, hash);
    }
  });

for (const colours of ["dark", "light"])
  test(`a company search leads to a mock interview, ${colours}`, async ({
    page,
  }) => {
    await signedIn(page, { resume: true });
    if (colours === "light") await lightColours(page);
    await page.goto("/#company");
    await page.reload();
    await page.getByLabel("Company name").fill("Northwind");
    await page
      .getByRole("button", { name: "Find interview questions" })
      .click();
    await expect(
      page.getByRole("heading", { name: "Northwind interviews" }),
    ).toBeVisible({ timeout: 20_000 });
    await page.getByRole("button", { name: "See sources" }).click();
    await page
      .getByRole("button", { name: /^AI and machine learning/ })
      .click();
    await expect(
      page.getByText("How would you deal with overfitting?"),
    ).toBeVisible();
    await page.getByRole("button", { name: /Behavioural and HR/ }).click();
    await page.getByText("Why do you want to join Northwind?").click();
    await page.getByLabel("Choose: Why do you want to join Northwind?").check();
    await page.getByRole("button", { name: "Show how to answer" }).click();
    await expect(page.getByText("Build your own answer")).toBeVisible();
    await expectAccessible(page, "company guide");
    await page.getByRole("button", { name: "My interview is soon" }).click();
    await expectAccessible(page, "company guide, little time");
    await page.getByRole("button", { name: "Show the full plan" }).click();
    await page.getByRole("button", { name: /Coding and technical/ }).click();
    await page.getByRole("button", { name: /^Hash tables/ }).click();
    const question = "Given an array of integers, find two numbers";
    await page.getByRole("button", { name: /^Arrays/ }).click();
    await page.locator("summary", { hasText: question }).click();
    await page.getByRole("button", { name: "Show a hint" }).click();
    await expect(page.getByText("Written hint")).toBeVisible();
    await page.getByRole("button", { name: "Show answer" }).click();
    await expect(page.getByText("Written code")).toBeVisible();
    await expectAccessible(page, "company guide, answer");
    await page.getByLabel(question).check();
    await page
      .getByRole("button", { name: "Practise chosen questions" })
      .click();
    await page.getByLabel(/Type my answers instead/).check();
    await page.getByLabel(/Use this role and resume/).check();
    await page.getByRole("button", { name: /Start/ }).click();
    await expect(
      page.getByText("Why do you want to join Northwind?").first(),
    ).toBeVisible();
    await page.getByLabel("Type your answer").fill("I like its products.");
    await page.getByRole("button", { name: "Send answer" }).click();
    await expect(
      page.getByText(question).filter({ visible: true }).first(),
    ).toBeVisible();

    await page.goto("/#company");
    await page.reload();
    await page.getByLabel("Company name").fill("Northwind");
    await page
      .getByRole("button", { name: "Find interview questions" })
      .click();
    await page.getByRole("button", { name: /Behavioural and HR/ }).click();
    await expect(page.getByText("Practised", { exact: true })).toHaveCount(1);
  });

test("interview pages are accessible", async ({ page }) => {
  test.slow();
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
