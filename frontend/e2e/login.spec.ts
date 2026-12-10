// Logging in through the form, as the run user from auth.setup.ts. These two log in for
// real (2 of the API's 60 register/login calls per minute), so they start logged out.
import { readFileSync } from 'node:fs'

import { expect, RUN_USER_FILE, test } from './fixtures.ts'

test.use({ storageState: { cookies: [], origins: [] } })

const user = (): { email: string; password: string } => JSON.parse(readFileSync(RUN_USER_FILE, 'utf8'))

test.describe('Login', () => {
  test('a wrong password shows an error and stays on /login', async ({ page }) => {
    await page.goto('/login')
    await page.getByLabel('Email').fill(user().email)
    // exact: the eye button next to it is "Show password"
    await page.getByLabel('Password', { exact: true }).fill('wrong-password')
    await page.getByRole('button', { name: 'Sign in' }).click()

    await expect(page.getByRole('alert')).toHaveText('invalid email or password')
    await expect(page).toHaveURL(/\/login$/)
  })

  test('the right password goes to /management', async ({ page }) => {
    await page.goto('/login')
    await page.getByLabel('Email').fill(user().email)
    await page.getByLabel('Password', { exact: true }).fill(user().password)
    await page.getByRole('button', { name: 'Sign in' }).click()

    await expect(page).toHaveURL(/\/management$/)
    // the member Navbar only shows once logged in
    await expect(page.getByRole('link', { name: 'Management' })).toBeVisible()
  })
})
