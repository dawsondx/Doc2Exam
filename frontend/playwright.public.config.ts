import { defineConfig } from "@playwright/test";

const baseURL = "http://127.0.0.1:4178";

export default defineConfig({
  testDir: "./tests-public",
  timeout: 90_000,
  expect: { timeout: 12_000 },
  use: { baseURL, actionTimeout: 10_000 },
  webServer: {
    command: "npm run dev -- --mode publicmock --host 127.0.0.1 --port 4178 --strictPort",
    url: baseURL,
    reuseExistingServer: false,
  },
});
