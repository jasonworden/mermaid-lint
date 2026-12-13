// End-to-end tests for the playground (e2e/), in a real browser against the
// built site: merman's WASM only starts in a browser, so nothing else can
// check that the browser entry of core gives the verdicts the Node one does.
// Run with `pnpm docs-site:e2e`, after `pnpm docs-site:build`.
import { defineConfig, devices } from '@playwright/test';

const PORT = 4391;

export default defineConfig({
  testDir: './e2e',
  // The parity test walks every example; one worker keeps it steady in CI.
  workers: 1,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? 'github' : 'list',
  use: {
    baseURL: `http://localhost:${PORT}`,
    trace: 'retain-on-failure',
  },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
  webServer: {
    command: `node e2e/serve.mjs ${PORT}`,
    url: `http://localhost:${PORT}/playground/`,
    reuseExistingServer: !process.env.CI,
  },
});
