// The per-email login limit (API only, no page): past 10 failed logins in 15 minutes, an email
// gets 429 from any browser that hasn't logged in to it before, even with the right password,
// while the owner's browser (it has the `device` cookie) still gets in. It uses its own user
// and about 26 of the API's 60 register/login calls per minute.
import type { APIRequestContext, APIResponse } from '@playwright/test'

import { expect, ok, test, uniq } from './fixtures.ts'

const LIMIT = 10 // failed logins per email per window, as loginAttemptLimit in the API
const LIMITED = /^too many failed logins for this account, try again in \d+ minutes?$/

test.use({ storageState: { cookies: [], origins: [] } })

const login = (api: APIRequestContext, email: string, password: string): Promise<APIResponse> =>
  api.post('/api/auth/login', { data: { email, password } })

async function expectLimited(res: APIResponse): Promise<void> {
  expect(res.status()).toBe(429)
  // the per-email message, not the per-IP limiter's "rate limit exceeded"
  expect((await res.json()).message).toMatch(LIMITED)
  expect(Number(res.headers()['retry-after'])).toBeGreaterThan(0)
}

test.describe('Login limit per email', () => {
  test('locks out a new browser after 10 failures but not the owner', async ({ playwright, baseURL }) => {
    const user = { email: `${uniq('throttle')}@e2e.local`.toLowerCase(), password: 'throttle-password-1' }
    const owner = await playwright.request.newContext({ baseURL })
    const stranger = await playwright.request.newContext({ baseURL })

    await ok(owner.post('/api/auth/register', { data: { username: 'throttle', ...user } }))
    await ok(login(owner, user.email, user.password))
    const cookies = (await owner.storageState()).cookies.map((c) => c.name)
    expect(cookies).toContain('device')

    for (let i = 1; i <= LIMIT; i++) {
      expect(await login(stranger, user.email, 'wrong-password').then((r) => r.status()), `failure ${i}`).toBe(401)
    }
    await expectLimited(await login(stranger, user.email, 'wrong-password'))
    // the right password too, so a correct guess past the limit doesn't show
    await expectLimited(await login(stranger, user.email, user.password))

    // the owner's browser remembers the email and isn't limited
    await ok(login(owner, user.email, user.password))

    await ok(owner.delete('/api/users/me'))
    await owner.dispose()
    await stranger.dispose()
  })

  test('limits an email with no account the same way', async ({ playwright, baseURL }) => {
    // otherwise a 429 would tell which emails are registered
    const api = await playwright.request.newContext({ baseURL })
    const email = `${uniq('nobody')}@e2e.local`.toLowerCase()

    for (let i = 1; i <= LIMIT; i++) {
      expect(await login(api, email, 'wrong-password').then((r) => r.status()), `failure ${i}`).toBe(401)
    }
    await expectLimited(await login(api, email, 'wrong-password'))
    await api.dispose()
  })
})
