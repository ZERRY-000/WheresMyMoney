// Leaving Management with unsaved changes asks first (react-router's useBlocker):
// Stay, Discard or Save and leave. Logout is a route, so it is asked too.
import type { Page } from '@playwright/test'

import { expect, test, type Notebook } from './fixtures.ts'

// Opens the notebook and types one complete new row, so there is something unsaved.
async function typeRow(page: Page, nb: Notebook, topic: string) {
  await page.goto(`/management?nb=${nb.id}`)
  const row = page.getByRole('rowgroup', { name: 'New rows' }).getByRole('row').first()
  await row.locator('[data-field="type"]').selectOption('expense')
  await row.locator('[data-field="topic"]').fill(topic)
  await row.locator('[data-field="amount"]').fill('99')
  await expect(page.getByRole('button', { name: /^Save/ })).toContainText('1 new')
  return row
}

const leaveDialog = (page: Page) => page.getByRole('dialog').filter({ has: page.getByRole('heading', { name: 'Unsaved changes' }) })

test.describe('Unsaved changes', () => {
  test('Stay keeps the page and the typed row', async ({ page, api }) => {
    const nb = await api.createNotebook()
    const row = await typeRow(page, nb, 'stay here')

    await page.getByRole('link', { name: 'Dashboard' }).click()
    await expect(leaveDialog(page)).toBeVisible()
    await leaveDialog(page).getByRole('button', { name: 'Stay' }).click()

    await expect(leaveDialog(page)).toBeHidden()
    await expect(page).toHaveURL(/\/management\?nb=/)
    await expect(row.locator('[data-field="topic"]')).toHaveValue('stay here')
  })

  test('Discard goes on and drops the changes', async ({ page, api }) => {
    const nb = await api.createNotebook()
    await typeRow(page, nb, 'throw away')

    await page.getByRole('link', { name: 'Dashboard' }).click()
    await leaveDialog(page).getByRole('button', { name: 'Discard' }).click()

    await expect(page).toHaveURL(/\/dashboard/)
    await expect(page.getByRole('dialog')).toHaveCount(0)
    expect(await api.listTransactions(nb)).toHaveLength(0)
  })

  test('Save and leave saves, then goes on', async ({ page, api }) => {
    const nb = await api.createNotebook()
    await typeRow(page, nb, 'keep me')

    await page.getByRole('link', { name: 'Dashboard' }).click()
    await leaveDialog(page).getByRole('button', { name: 'Save and leave' }).click()

    await expect(page).toHaveURL(/\/dashboard/)
    const saved = await api.listTransactions(nb)
    expect(saved.map((t) => [t.topic, t.amount])).toEqual([['keep me', 9900]])
  })

  test('Logout asks too', async ({ page, api }) => {
    const nb = await api.createNotebook()
    await typeRow(page, nb, 'before logout')

    await page.getByRole('link', { name: 'Logout' }).click()
    await expect(leaveDialog(page)).toBeVisible()
    await leaveDialog(page).getByRole('button', { name: 'Stay' }).click()
    await expect(page).toHaveURL(/\/management\?nb=/)
  })

  test('nothing unsaved: leaving is not asked', async ({ page, api }) => {
    const nb = await api.createNotebook()
    await page.goto(`/management?nb=${nb.id}`)
    await expect(page.getByText('No transactions in this notebook yet.')).toBeVisible()

    await page.getByRole('link', { name: 'Dashboard' }).click()
    await expect(page).toHaveURL(/\/dashboard/)
    await expect(page.getByRole('dialog')).toHaveCount(0)
  })
})
