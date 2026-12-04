// Management grid: new rows, edits to saved rows and deletions all wait for the Save
// button, which lists them in a popup first. Each test opens its own notebook.
import type { Locator, Page } from '@playwright/test'

import { expect, test } from './fixtures.ts'

// The grid's cells have no labels; data-field is what the app itself uses to move focus.
const cell = (row: Locator, field: 'date' | 'type' | 'topic' | 'detail' | 'amount') => row.locator(`[data-field="${field}"]`)
const newRows = (page: Page) => page.getByRole('rowgroup', { name: 'New rows' }).getByRole('row')
// skips the "Saved · newest first" heading row and the "Loading…" / empty message rows
const savedRows = (page: Page) =>
  page.getByRole('rowgroup', { name: 'Saved rows' }).getByRole('row').filter({ has: page.locator('[data-field]') })
const saveBar = (page: Page) => page.getByRole('button', { name: /^Save/ })

type RowInput = { type: 'income' | 'expense'; topic: string; amount: string }

async function fillRow(row: Locator, r: RowInput) {
  await cell(row, 'type').selectOption(r.type)
  await cell(row, 'topic').fill(r.topic)
  await cell(row, 'amount').fill(r.amount)
}

test.describe('Management', () => {
  test('three new rows go through the popup into Saved; an incomplete row is not sent', async ({ page, api }) => {
    const nb = await api.createNotebook()
    await page.goto(`/management?nb=${nb.id}`)
    await expect(page.getByText('No transactions in this notebook yet.')).toBeVisible()

    const rows = newRows(page)
    await fillRow(rows.nth(0), { type: 'expense', topic: 'rice', amount: '45' })
    const more: RowInput[] = [
      { type: 'expense', topic: 'bus', amount: '15.50' },
      { type: 'income', topic: 'salary', amount: '1000' },
    ]
    for (const [i, r] of more.entries()) {
      await page.getByRole('button', { name: 'Add row' }).click()
      await fillRow(rows.nth(i + 1), r)
    }
    // topic only: no type, no amount
    await page.getByRole('button', { name: 'Add row' }).click()
    await cell(rows.nth(3), 'topic').fill('half typed')

    await expect(saveBar(page)).toContainText('3 new')
    await saveBar(page).click()
    const dialog = page.getByRole('dialog')
    await expect(dialog.getByRole('heading', { name: 'Save changes' })).toBeVisible()
    await expect(dialog).toContainText('1 row with a problem')
    await expect(dialog.getByRole('row')).toHaveCount(4) // header + the 3 complete rows
    await expect(dialog).not.toContainText('half typed')
    await dialog.getByRole('button', { name: 'Save', exact: true }).click()

    await expect(dialog).toBeHidden()
    await expect(savedRows(page)).toHaveCount(3)
    expect((await api.listTransactions(nb)).map((t) => t.topic).sort()).toEqual(['bus', 'rice', 'salary'])
    // the incomplete row stays as a draft
    await expect(newRows(page)).toHaveCount(1)
    await expect(cell(newRows(page).first(), 'topic')).toHaveValue('half typed')
  })

  test('editing a saved row turns it amber; typing the old value back clears it', async ({ page, api }) => {
    const nb = await api.createNotebook()
    await api.createTransactions(nb, [{ topic: 'lunch', amount: 12000 }])
    await page.goto(`/management?nb=${nb.id}`)

    const row = savedRows(page).first()
    await expect(cell(row, 'topic')).toHaveValue('lunch')
    await cell(row, 'topic').fill('lunch with friends')
    await expect(row).toHaveClass(/bg-amber-50/)
    await expect(row.getByLabel('Edited')).toBeVisible()
    await expect(saveBar(page)).toContainText('1 edited')

    await cell(row, 'topic').fill('lunch')
    await expect(row).not.toHaveClass(/bg-amber-50/)
    await expect(row.getByLabel('Edited')).toHaveCount(0)
    await expect(saveBar(page)).toHaveCount(0) // nothing left to save
  })

  test('a saved edit is still there after a reload', async ({ page, api }) => {
    const nb = await api.createNotebook()
    await api.createTransactions(nb, [{ topic: 'coffee', amount: 12000 }])
    await page.goto(`/management?nb=${nb.id}`)

    const row = savedRows(page).first()
    await expect(cell(row, 'amount')).toHaveValue('120.00')
    await cell(row, 'amount').fill('150')
    await cell(row, 'amount').press('Tab')
    await saveBar(page).click()
    const dialog = page.getByRole('dialog')
    // the popup shows the changed cell as old → new
    await expect(dialog).toContainText('120.00')
    await expect(dialog).toContainText('150.00')
    await dialog.getByRole('button', { name: 'Save', exact: true }).click()
    await expect(dialog).toBeHidden()

    await page.reload()
    await expect(cell(savedRows(page).first(), 'amount')).toHaveValue('150.00')
    expect((await api.listTransactions(nb))[0].amount).toBe(15000)
  })

  test('🗑 strikes a row through, ↺ keeps it, and 🗑 + Save removes it', async ({ page, api }) => {
    const nb = await api.createNotebook()
    await api.createTransactions(nb, [{ topic: 'snack', amount: 2000 }])
    await page.goto(`/management?nb=${nb.id}`)

    const row = savedRows(page).first()
    await expect(cell(row, 'topic')).toHaveValue('snack')
    await row.getByRole('button', { name: 'Delete this row' }).click()
    await expect(row).toHaveClass(/line-through/)
    await expect(row.getByLabel('Will be deleted')).toBeVisible()

    await row.getByRole('button', { name: 'Keep this row' }).click()
    await expect(row).not.toHaveClass(/line-through/)
    await expect(saveBar(page)).toHaveCount(0)

    await row.getByRole('button', { name: 'Delete this row' }).click()
    await expect(saveBar(page)).toContainText('1 deleted')
    await saveBar(page).click()
    await page.getByRole('dialog').getByRole('button', { name: 'Save', exact: true }).click()

    await expect(page.getByText('No transactions in this notebook yet.')).toBeVisible()
    await expect(savedRows(page)).toHaveCount(0)
    expect(await api.listTransactions(nb)).toHaveLength(0)
  })

  test('clicking a category chip fills the focused row', async ({ page, api }) => {
    const nb = await api.createNotebook()
    const cat = await api.createCategory({ type: 'expense' })
    await page.goto(`/management?nb=${nb.id}`)

    const row = newRows(page).first()
    await cell(row, 'topic').click()
    const chip = page.getByRole('button', { name: cat.name, exact: true })
    await chip.click()

    await expect(row.getByLabel('Category')).toHaveValue(cat.id)
    await expect(cell(row, 'type')).toHaveValue('expense') // the type follows the category
    await expect(chip).toHaveAttribute('aria-pressed', 'true')
    // the chip doesn't take the focus, so typing can go on
    await expect(cell(row, 'topic')).toBeFocused()
  })
})
