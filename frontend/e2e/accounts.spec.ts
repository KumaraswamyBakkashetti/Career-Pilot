import { readdir, readFile } from "node:fs/promises";
import { expect, test } from "@playwright/test";
import { newEmail, PASSWORD, RESUME, signedIn } from "./support";

const MAIL = "../artifacts/browser/mail";
const NEW_PASSWORD = "a-different-password";

async function resetLink(email: string): Promise<string> {
  for (const name of await readdir(MAIL).catch(() => [])) {
    // Undo the line wrapping that email applies to long lines.
    const text = (await readFile(`${MAIL}/${name}`, "utf8"))
      .replace(/=\r?\n/g, "")
      .replaceAll("=3D", "=");
    const link = /http\S+#reset=\S+/.exec(text);
    if (text.includes(`To: ${email}`) && link) return link[0];
  }
  return "";
}

test("a new student signs up, sets up a profile and comes back later", async ({
  page,
}) => {
  await page.goto("/");
  await page.getByRole("button", { name: /Create an account/ }).click();
  await page.getByLabel("Display name").fill("Asha Rao");
  await page.getByLabel("Email").fill(newEmail());
  await page.getByLabel("Password", { exact: true }).fill(PASSWORD);
  await page.getByRole("button", { name: "Create private workspace" }).click();

  await page.getByRole("checkbox", { name: /Backend Developer/ }).check();
  await page.getByRole("button", { name: "Continue" }).click();
  await page.getByRole("button", { name: "Skip for now" }).click();
  await page.getByLabel("Upload resume").setInputFiles(RESUME);
  await page.getByRole("button", { name: "Finish setup" }).click();

  const hero = page.getByRole("heading", { name: /^Good .*, Asha Rao!/ });
  await expect(hero).toBeVisible();
  await page.reload();
  await expect(hero).toBeVisible();
  // The credential must stay out of reach of scripts on the page.
  expect(await page.evaluate(() => document.cookie)).toBe("");

  // On a phone, signing out is behind the menu button.
  const menu = page.getByRole("button", { name: "All pages" });
  if (await menu.isVisible()) await menu.click();
  await page.getByRole("button", { name: "Sign out" }).click();
  await expect(
    page.getByRole("heading", { name: "Welcome back." }),
  ).toBeVisible();
  await page.reload();
  await expect(
    page.getByRole("heading", { name: "Welcome back." }),
  ).toBeVisible();
});

test("a forgotten password is reset through the emailed link", async ({
  page,
  context,
}) => {
  const email = await signedIn(page);
  await context.clearCookies();
  await page.goto("/");
  await page.getByRole("button", { name: "Forgot your password?" }).click();
  await page.getByLabel("Email").fill(email);
  await page.getByRole("button", { name: "Send reset link" }).click();
  await expect(page.getByRole("status")).toContainText("reset link is on");

  await expect.poll(() => resetLink(email), { timeout: 15_000 }).not.toBe("");
  const link = await resetLink(email);
  const other = await context.newPage();
  await other.goto(link);
  await expect(other).not.toHaveURL(/reset=/);
  await other.getByLabel("New password", { exact: true }).fill(NEW_PASSWORD);
  await other.getByRole("button", { name: "Save and sign in" }).click();
  await expect(
    other.getByRole("heading", { name: /^Good .*, Asha Rao!/ }),
  ).toBeVisible();
});

test("signing in again keeps the page after the session ends", async ({
  page,
  context,
}) => {
  const email = await signedIn(page);
  await page.goto("/#settings");
  await page.getByLabel("Current password", { exact: true }).fill(PASSWORD);
  await page.getByLabel("New password", { exact: true }).fill(NEW_PASSWORD);
  await context.clearCookies();
  await page.getByRole("button", { name: "Change password" }).click();

  const dialog = page.getByRole("dialog", { name: "Sign in to continue" });
  await page.keyboard.press("Escape");
  await dialog.getByLabel("Email").fill(email);
  await dialog.getByLabel("Password", { exact: true }).fill(PASSWORD);
  await dialog.getByRole("button", { name: "Sign in" }).click();
  await expect(dialog).toBeHidden();
  await page.getByRole("button", { name: "Change password" }).click();
  await expect(page.getByText("Your password was changed.")).toBeVisible();
});
