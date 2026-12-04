// Runs once after the specs: deletes the run user, and with it every notebook, category
// and transaction the tests left behind. Uses the saved cookie, so no login is needed.
import { expect, test as teardown } from '@playwright/test'

import { AUTH_FILE } from './fixtures.ts'

teardown('delete the run user', async ({ playwright, baseURL }) => {
  const api = await playwright.request.newContext({ baseURL, storageState: AUTH_FILE })
  const res = await api.delete('/api/users/me')
  expect(res.status()).toBe(204)
  await api.dispose()
})
