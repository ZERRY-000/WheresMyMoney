// Phone layout (below 768px): Management and the Dashboard show cards instead of the grid,
// and a transaction is added or edited on its own page, saved right away.
import type { Page } from '@playwright/test'

import { expect, test, uniq } from './fixtures.ts'

test.use({ viewport: { width: 390, height: 844 }, hasTouch: true })

const DAY = '2026-03-10'
const MINUS = '−' // U+2212, what the page prints for expenses

const card = (page: Page, topic: string) =>
  page.getByRole('list', { name: 'Transactions' }).getByRole('listitem').filter({ hasText: topic })

test.describe('Phone layout', () => {
  test('add, edit and delete a transaction through the cards', async ({ page, api }) => {
    const nb = await api.createNotebook()
    const catName = uniq('cat') // made through the form's + popup; the run user's teardown removes it
    await page.goto(`/management?nb=${nb.id}`)
    await expect(page.getByText('No transactions in this notebook yet.')).toBeVisible()

    // add: the form checks before anything is sent
    await page.getByRole('link', { name: 'New transaction' }).click()
    await expect(page).toHaveURL(/\/management\/new\?nb=/)
    await page.getByRole('button', { name: 'Save' }).click()
    await expect(page.getByText('Topic is required')).toBeVisible()

    // a new category from the form: the popup creates it and the form picks it
    await page.getByRole('button', { name: 'New expense category' }).click()
    const popup = page.getByRole('dialog')
    await popup.getByLabel('Name').fill(catName)
    await popup.getByRole('button', { name: 'Create' }).click()
    await expect(popup).toHaveCount(0)
    await expect(page.getByRole('button', { name: catName, exact: true })).toHaveAttribute('aria-pressed', 'true')
    await expect(page).toHaveURL(/\/management\/new\?nb=/) // creating it didn't submit the form
    await expect(page.getByText('Topic is required')).toBeVisible() // still the same form, not saved
    await page.getByLabel('Topic').fill('noodles')
    await page.getByLabel('Amount (฿)').fill('45.5')
    await page.getByRole('button', { name: 'Save' }).click()
    await expect(page).toHaveURL(new RegExp(`/management\\?nb=${nb.id}$`))
    await expect(card(page, 'noodles')).toContainText(`${MINUS}45.50`)
    await expect(card(page, 'noodles')).toContainText(catName)

    // edit: open the card, Edit, change the amount
    await card(page, 'noodles').getByRole('button', { expanded: false }).click()
    await card(page, 'noodles').getByRole('link', { name: 'Edit' }).click()
    await expect(page.getByLabel('Topic')).toHaveValue('noodles')
    await page.getByLabel('Amount (฿)').fill('60')
    await page.getByRole('button', { name: 'Save' }).click()
    await expect(card(page, 'noodles')).toContainText(`${MINUS}60.00`)

    // delete, after the confirm
    await card(page, 'noodles').getByRole('button', { expanded: false }).click()
    await card(page, 'noodles').getByRole('button', { name: 'Delete' }).click()
    await page.getByRole('dialog').getByRole('button', { name: 'Delete', exact: true }).click()
    await expect(card(page, 'noodles')).toHaveCount(0)
    expect(await api.listTransactions(nb)).toHaveLength(0)
  })

  test('the Dashboard shows read-only cards and the Total', async ({ page, api }) => {
    const nb = await api.createNotebook()
    await api.createTransactions(nb, [
      { topic: 'rent', amount: 500000, day: DAY, detail: 'March' },
      { topic: 'salary', amount: 2000000, type: 'income', day: DAY },
    ])
    await page.goto(`/dashboard?nb=${nb.id}&from=${DAY}&to=${DAY}`)

    const total = page.getByRole('status', { name: 'Total' })
    await expect(total).toContainText('2 rows')
    await expect(total).toContainText('+15,000.00')

    await card(page, 'rent').getByRole('button').click()
    await expect(card(page, 'rent')).toContainText('March')
    await expect(card(page, 'rent')).toContainText(nb.name)
    await expect(card(page, 'rent').getByRole('link', { name: 'Edit' })).toHaveCount(0)
  })
})
