// Account page. Username and a wrong current password use the run user; changing the
// password and deleting the account use a user of their own, so login.spec.ts (which
// logs in as the run user at the same time) and the rest of the suite aren't affected.
import type { BrowserContext, Page } from '@playwright/test'

import { expect, ok, test, uniq } from './fixtures.ts'

test.describe('Account', () => {
  test('a new username is saved', async ({ page }) => {
    const name = uniq('e2e-name')
    await page.goto('/account')
    await page.getByLabel('Username').fill(name)
    await page.getByRole('button', { name: 'Save' }).click()
    await expect(page.getByText('Saved', { exact: true })).toBeVisible()

    await page.reload()
    await expect(page.getByLabel('Username')).toHaveValue(name)
  })

  test('a wrong current password shows an error', async ({ page }) => {
    await page.goto('/account')
    // exact: each box also has a "Show password" button
    await page.getByLabel('Current password', { exact: true }).fill('not-my-password')
    await page.getByLabel('New password', { exact: true }).fill('new-password-123')
    await page.getByLabel('Confirm password', { exact: true }).fill('new-password-123')
    await page.getByRole('button', { name: 'Change' }).click()

    await expect(page.getByRole('alert').filter({ hasText: 'current password is wrong' })).toBeVisible()
  })
})

// Serial: the second test deletes the user the first one changed the password of.
// 3 register/login calls: register + login here, and the login with the new password.
test.describe('Account of its own user', () => {
  test.describe.configure({ mode: 'serial' })

  const email = `e2e-own-${Date.now()}-${Math.random().toString(36).slice(2, 6)}@e2e.local`
  const oldPassword = 'old-password-123'
  const newPassword = 'new-password-456'
  let context: BrowserContext
  let page: Page

  test.beforeAll(async ({ browser, baseURL }) => {
    // not the run user's cookie: a context with nobody logged in yet
    context = await browser.newContext({ baseURL, timezoneId: 'Asia/Bangkok' })
    await ok(context.request.post('/api/auth/register', { data: { username: 'e2e-own', email, password: oldPassword } }))
    await ok(context.request.post('/api/auth/login', { data: { email, password: oldPassword } }))
    page = await context.newPage()
  })

  test.afterAll(async () => {
    // if a test failed before the delete, don't leave the user behind (401 = already gone)
    await context.request.delete('/api/users/me')
    await context.close()
  })

  test('after a password change, the new password logs in', async () => {
    await page.goto('/account')
    await page.getByLabel('Current password', { exact: true }).fill(oldPassword)
    await page.getByLabel('New password', { exact: true }).fill(newPassword)
    await page.getByLabel('Confirm password', { exact: true }).fill(newPassword)
    await page.getByRole('button', { name: 'Change' }).click()
    await expect(page.getByText('Password changed')).toBeVisible()

    await page.getByRole('link', { name: 'Logout' }).click()
    await expect(page).toHaveURL(/\/login$/)
    await page.getByLabel('Email').fill(email)
    await page.getByLabel('Password', { exact: true }).fill(newPassword)
    await page.getByRole('button', { name: 'Sign in' }).click()
    await expect(page).toHaveURL(/\/management$/)
  })

  test('deleting the account goes to /login and ends the session', async () => {
    await page.goto('/account')
    await page.getByRole('button', { name: 'Delete account' }).click()
    const dialog = page.getByRole('dialog')
    await dialog.getByLabel('Email to confirm').fill(email)
    await dialog.getByRole('button', { name: 'Delete account' }).click()

    await expect(page).toHaveURL(/\/login$/)
    expect((await context.request.get('/api/users/me')).status()).toBe(401)
  })
})
