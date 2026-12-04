import { defineConfig, devices } from '@playwright/test'

// E2E tests in e2e/, run with `npm run e2e`. The app must already be running (the docker
// stack on :8080 by default); this config does not start it. Docs: https://playwright.dev
//
// Order: `setup` registers a fresh user for this run and saves its login cookie,
// `chromium` runs every spec with that cookie, `teardown` deletes the user (and its data).
// Nothing depends on the seed users, so the suite runs on an empty database (CI).

const CI = !!process.env.CI
const AUTH_FILE = 'e2e/.auth/user.json' // same path as AUTH_FILE in e2e/fixtures.ts

export default defineConfig({
  testDir: 'e2e',
  // Every test makes its own notebooks and categories, so tests can run side by side.
  fullyParallel: true,
  forbidOnly: CI,
  retries: CI ? 2 : 0,
  workers: CI ? 2 : undefined,
  reporter: [['list'], ['html', { open: 'never' }]],

  use: {
    // E2E_URL=http://localhost:5173 npm run e2e tests the Vite dev server instead.
    baseURL: process.env.E2E_URL ?? 'http://localhost:8080',
    // The app's "today" and day keys use the browser's clock; pin it to Thai time so a
    // CI runner on UTC sees the same days as the API's exports.
    timezoneId: 'Asia/Bangkok',
    trace: 'on-first-retry',
    screenshot: 'only-on-failure',
  },

  // chromium is listed first because `--ui` opens with only the first project ticked.
  // The run order comes from dependencies/teardown, not from this list.
  projects: [
    {
      name: 'chromium',
      use: { ...devices['Desktop Chrome'], storageState: AUTH_FILE },
      dependencies: ['setup'],
    },
    { name: 'setup', testMatch: /auth\.setup\.ts/, teardown: 'teardown' },
    { name: 'teardown', testMatch: /auth\.teardown\.ts/, use: { storageState: AUTH_FILE } },
  ],
})
