import { defineConfig, devices } from "@playwright/test"

// Read-only E2E tests targeting the production Relay web app.
// No login, no state changes — public pages only.
// Set BASE_URL to override the production URL.
const BASE_URL = process.env.BASE_URL ?? "https://app.getrelay.software"

export default defineConfig({
  testDir: "./e2e",
  timeout: 30_000,
  expect:  { timeout: 10_000 },
  fullyParallel: true,
  retries: 1,
  reporter: [["list"], ["json", { outputFile: "e2e-results.json" }]],
  use: {
    baseURL: BASE_URL,
    trace:   "on-first-retry",
  },
  projects: [
    {
      name:  "chromium",
      use:   { ...devices["Desktop Chrome"] },
    },
  ],
})
