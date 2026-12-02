// Our first end-to-end (E2E) test. It opens a real Chromium browser, goes to the real app
// (the docker stack, see playwright.config.ts) and logs in the way a person would: by typing
// into the boxes and clicking the button. The API and database behind it are real too.
//
// Before running: start the stack and seed the mock users (alice@seed.local / password123).
// The docker and seed commands are in CLAUDE.md (repo root). Then: `npm run e2e`.
//
// Note: the API allows only 10 logins per minute per IP, so this file logs in just twice.

// `test` defines a test, `expect` makes checks ("assertions"). Both come from Playwright.
import { expect, test } from '@playwright/test'

// `test.describe` groups related tests under one name. In the output they show as "Login › ...".
test.describe('Login', () => {
  // Each test gets its own fresh `page`: a new browser tab with no cookies, so tests can't
  // affect each other (one test being logged in does not log in the next one).
  test('a wrong password shows an error and stays on /login', async ({ page }) => {
    // page.goto opens a URL. A path like '/login' is added to `baseURL` from the config,
    // so this opens http://localhost:8080/login. It waits for the page to load.
    await page.goto('/login')

    // Find the inputs the way a user (or a screen reader) would: by their label.
    // Our inputs have aria-label="Email" / "Password" (copied from the placeholder).
    // `exact: true` matters for the password: without it, "Password" would also match the
    // eye button next to it, whose label is "Show password".
    // fill() clicks into the input, clears it, and types the text.
    await page.getByLabel('Email').fill('alice@seed.local')
    await page.getByLabel('Password', { exact: true }).fill('wrong-password')

    // getByRole finds an element by what it is (a button) and its visible name ("Sign in").
    // This is the most user-like locator, so it is the first choice.
    // click() waits until the button is visible and enabled, then clicks it.
    await page.getByRole('button', { name: 'Sign in' }).click()

    // The page shows the API's error in a <p role="alert"> under the form.
    // `expect(...).toBeVisible()` does NOT check just once: it keeps retrying (up to 5 seconds
    // by default) until the alert appears. That auto-waiting is why we never need sleep() here,
    // even though the login request takes a moment.
    const error = page.getByRole('alert')
    await expect(error).toBeVisible()
    // toHaveText checks the text inside it (it auto-waits too). This text comes from the backend.
    await expect(error).toHaveText('invalid email or password')

    // toHaveURL checks the address bar. A wrong password must not navigate anywhere.
    // A regular expression (/.../) matches part of the URL, so we don't repeat the host.
    await expect(page).toHaveURL(/\/login$/)
  })

  test('the right password goes to /management', async ({ page }) => {
    // Same steps as above, with the seed user's real password.
    await page.goto('/login')
    await page.getByLabel('Email').fill('alice@seed.local')
    await page.getByLabel('Password', { exact: true }).fill('password123')
    await page.getByRole('button', { name: 'Sign in' }).click()

    // After a good login the app navigates to /management. toHaveURL waits for that to happen.
    await expect(page).toHaveURL(/\/management$/)

    // The logged-in Navbar has a "Management" link. Seeing it proves we really are logged in
    // (the guest Navbar on /login only has "Login" and "Register").
    await expect(page.getByRole('link', { name: 'Management' })).toBeVisible()
  })
})
