import { defineConfig } from "@playwright/test";

const baseURL = "http://127.0.0.1:4179";

export default defineConfig({
  testDir: "./tests-dual",
  timeout: 90_000,
  expect: { timeout: 12_000 },
  use: { baseURL, actionTimeout: 10_000 },
  webServer: {
    command: "node scripts/serve-site.mjs",
    url: baseURL,
    reuseExistingServer: false,
    env: { PORT: "4179" },
  },
});
