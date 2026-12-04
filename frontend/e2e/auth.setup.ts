// Runs once before the specs: registers a brand-new user for this run and logs it in
// through the API (2 of the 10 register/login calls the API allows per minute per IP).
// The cookie is saved for every spec; the email and password are saved for login.spec.ts.
import { mkdirSync, writeFileSync } from 'node:fs'
import path from 'node:path'

import { test as setup } from '@playwright/test'

import { AUTH_FILE, ok, RUN_USER_FILE } from './fixtures.ts'

setup('register and log in the run user', async ({ request }) => {
  const user = {
    email: `e2e-${Date.now()}-${Math.random().toString(36).slice(2, 6)}@e2e.local`,
    password: 'e2e-password-123',
  }
  await ok(request.post('/api/auth/register', { data: { username: 'e2e', ...user } }))
  await ok(request.post('/api/auth/login', { data: user }))

  mkdirSync(path.dirname(AUTH_FILE), { recursive: true })
  await request.storageState({ path: AUTH_FILE })
  writeFileSync(RUN_USER_FILE, JSON.stringify(user))
})
