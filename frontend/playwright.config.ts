import path from "node:path";
import { defineConfig, devices } from "@playwright/test";
import { VOICE_FILE } from "./e2e/voice";

const python = path.resolve(
  "../backend/.venv",
  process.platform === "win32" ? "Scripts/python.exe" : "bin/python",
);
const chromium = {
  permissions: ["microphone"],
  launchOptions: {
    args: [
      "--use-fake-ui-for-media-stream",
      "--use-fake-device-for-media-stream",
      `--use-file-for-fake-audio-capture=${VOICE_FILE}`,
    ],
  },
};

/** Needs the isolated databases from compose.test.yaml and TEST_NEO4J_PASSWORD. */
export default defineConfig({
  testDir: "e2e",
  outputDir: "../artifacts/browser/results",
  globalSetup: "./e2e/voice.ts",
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  workers: 2,
  reporter: "list",
  use: {
    baseURL: "http://127.0.0.1:5189",
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
    contextOptions: { reducedMotion: "reduce" },
  },
  projects: [
    { name: "desktop", use: { ...devices["Desktop Chrome"], ...chromium } },
    { name: "phone", use: { ...devices["Pixel 7"], ...chromium } },
  ],
  webServer: [
    { command: "node e2e/services.mjs", url: "http://127.0.0.1:8012" },
    {
      command: `"${python}" -m tests.browser_server`,
      cwd: "../backend",
      url: "http://127.0.0.1:8011/health/ready",
      timeout: 120_000,
    },
    {
      command: "npm run build && npm run preview -- --port 5189 --strictPort",
      url: "http://127.0.0.1:5189",
      env: { BACKEND_PROXY_TARGET: "http://127.0.0.1:8011" },
      timeout: 120_000,
    },
  ],
});
