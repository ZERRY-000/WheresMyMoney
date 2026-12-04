// Runs once after the specs: deletes the run user, and with it every notebook, category
// and transaction the tests left behind. Uses the saved cookie, so no login is needed.
import { expect, test as teardown } from '@playwright/test'

import { AUTH_FILE } from './fixtures.ts'

teardown('delete the run user', async ({ playwright, baseURL }) => {
  const api = await playwright.request.newContext({ baseURL, storageState: AUTH_FILE })
  const res = await api.delete('/api/users/me')
  // 401: setup failed this time and the file still holds the previous run's (deleted) user
  expect([204, 401]).toContain(res.status())
  await api.dispose()
})
