import { defineConfig } from "@playwright/test";

// Runs against the production build so the worker, the sample and the relative base are all exercised.
export default defineConfig({
  testDir: "e2e",
  timeout: 90_000,
  retries: process.env.CI ? 1 : 0,
  reporter: [["list"]],
  use: {
    baseURL: "http://127.0.0.1:4173",
    viewport: { width: 1400, height: 900 },
    // Locally the installed Chrome is enough; CI installs Chromium.
    channel: process.env.CI ? undefined : "chrome",
  },
  webServer: {
    // --mode e2e only exposes the graph handles tests read; everything else is the production build.
    command: "npx vite build --mode e2e && npm run preview -- --port 4173 --strictPort",
    url: "http://127.0.0.1:4173",
    reuseExistingServer: !process.env.CI,
    timeout: 180_000,
  },
});
