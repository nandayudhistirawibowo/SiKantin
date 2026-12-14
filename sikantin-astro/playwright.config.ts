import { defineConfig } from "@playwright/test";
import dotenv from "dotenv";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const appDirectory = dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: resolve(appDirectory, ".env.test.local") });

export default defineConfig({
  testDir: "./tests",
  timeout: 60_000,
  expect: { timeout: 10_000 },
  fullyParallel: false,
  workers: 1,
  reporter: [["list"], ["./tests/reporters/markdown-reporter.ts"]],
  use: {
    baseURL: process.env.E2E_BASE_URL || "http://localhost:4321",
    video: "on",
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
    launchOptions: { slowMo: 100 },
    viewport: { width: 1280, height: 800 },
  },
  webServer: {
    command: "npm run dev",
    url: "http://localhost:4321",
    reuseExistingServer: !process.env.CI,
    timeout: 120_000,
  },
});
