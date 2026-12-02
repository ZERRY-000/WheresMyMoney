import { defineConfig, devices } from '@playwright/test'

// Playwright settings for the end-to-end (E2E) tests in e2e/.
// Run them with `npm run e2e`. The app must already be running: this config does not start it.
// Docs: https://playwright.dev/docs/test-configuration
export default defineConfig({
  // Where the test files live. Playwright runs every *.spec.ts file in this folder.
  testDir: 'e2e',

  // If a test fails, run it again this many times before calling it failed.
  // On CI (where the CI env var is set) we allow 1 retry; on your machine 0, so failures show up at once.
  retries: process.env.CI ? 1 : 0,

  // How results are printed:
  // - 'list' prints one line per test in the terminal.
  // - 'html' also writes a report to playwright-report/; open it with `npx playwright show-report`.
  //   `open: 'never'` stops it from opening a browser tab by itself after every run.
  reporter: [['list'], ['html', { open: 'never' }]],

  // Settings shared by every test.
  use: {
    // The address of the app. `page.goto('/login')` becomes `<baseURL>/login`.
    // Default: the docker stack (`docker compose --profile app up -d --build`) on port 8080.
    // To test the Vite dev server instead: E2E_URL=http://localhost:5173 npm run e2e
    baseURL: process.env.E2E_URL ?? 'http://localhost:8080',

    // A trace is a recording of the test (every step, DOM snapshot, network call) you can replay.
    // 'on-first-retry' records one only when a failed test is retried, so passing runs stay fast.
    // Open one with `npx playwright show-trace <path-to-trace.zip>` or from the HTML report.
    trace: 'on-first-retry',

    // Save a screenshot of the page when a test fails (into test-results/), so you can see what went wrong.
    screenshot: 'only-on-failure',
  },

  // A "project" is one browser setup to run the tests in. We only use Chromium (Chrome's engine);
  // Firefox and WebKit (Safari) could be added here later the same way.
  projects: [
    {
      name: 'chromium',
      use: { ...devices['Desktop Chrome'] },
    },
  ],

  // No `webServer` option: Playwright could start the app for us, but this repo runs the whole
  // stack (db + api + web) in docker, which you start yourself before running the tests.
})
