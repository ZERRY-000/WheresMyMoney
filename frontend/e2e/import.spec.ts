// Import in the Management grid: a CSV file becomes new rows of the open notebook, which
// are checked and saved with the Save button like typed rows. Each test opens its own notebook.
import type { Page } from '@playwright/test'

import { expect, test } from './fixtures.ts'

const newRows = (page: Page) => page.getByRole('rowgroup', { name: 'New rows' }).getByRole('row')
const savedRows = (page: Page) =>
  page.getByRole('rowgroup', { name: 'Saved rows' }).getByRole('row').filter({ has: page.locator('[data-field]') })

/** Picks a file with the Import button's (hidden) file input. */
async function importFile(page: Page, name: string, lines: string[]) {
  await page.locator('input[type="file"]').setInputFiles({ name, mimeType: 'text/csv', buffer: Buffer.from(lines.join('\r\n')) })
}

test.describe('Import', () => {
  test('a CSV becomes new rows; Save stores them as imported, at the time in the file', async ({ page, api }) => {
    const nb = await api.createNotebook()
    const food = await api.createCategory({ type: 'expense' })
    await page.goto(`/management?nb=${nb.id}`)
    await expect(page.getByText('No transactions in this notebook yet.')).toBeVisible()

    await importFile(page, 'bank.csv', [
      'Date,Notebook,Type,Category,Topic,Detail,Amount',
      `2026-12-01 12:30,Ignored,expense,${food.name.toUpperCase()},ข้าวมันไก่,ร้านป้า,"1,234.50"`,
      '2026-12-02,Ignored,expense,No such category,BTS,,44',
      '2026-12-03,Ignored,expense,,Bad amount,,abc',
    ])

    // the bad row is listed, the other two are added (the empty row is replaced)
    const dialog = page.getByRole('dialog')
    await expect(dialog.getByRole('heading', { name: 'Rows not imported' })).toBeVisible()
    await expect(dialog.getByRole('row').nth(1)).toContainText('4')
    await expect(dialog).toContainText('amount must be a positive number of baht')
    await dialog.getByRole('button', { name: 'OK' }).click()
    await expect(dialog).toBeHidden()

    const rows = newRows(page)
    await expect(rows).toHaveCount(2)
    await expect(rows.nth(0).locator('[data-field="topic"]')).toHaveValue('ข้าวมันไก่')
    await expect(rows.nth(0).locator('[data-field="amount"]')).toHaveValue('1,234.50')
    await expect(rows.nth(0).locator('[data-field="date"]')).toHaveValue('2026-12-01')
    // the unknown category is left empty and flagged, but the row can still be saved
    await expect(rows.nth(1).getByLabel(/^Check: category "No such category" not found/)).toBeVisible()

    await page.getByRole('button', { name: /^Save/ }).click()
    const save = page.getByRole('dialog')
    await expect(save.getByRole('row')).toHaveCount(3) // header + the 2 rows
    await save.getByRole('button', { name: 'Save', exact: true }).click()
    await expect(save).toBeHidden()
    await expect(savedRows(page)).toHaveCount(2)

    const saved = await api.listTransactions(nb)
    const lunch = saved.find((t) => t.topic === 'ข้าวมันไก่')!
    expect(lunch).toMatchObject({ source: 'import', category_id: food.id, amount: 123450, detail: 'ร้านป้า' })
    expect(new Date(lunch.occurred_at).toISOString()).toBe('2026-12-01T05:30:00.000Z') // 12:30 Thai time
    expect(saved.find((t) => t.topic === 'BTS')).toMatchObject({ source: 'import', category_id: null, amount: 4400 })
  })

  test('a file without a needed column is refused with the reason', async ({ page, api }) => {
    const nb = await api.createNotebook()
    await page.goto(`/management?nb=${nb.id}`)
    await importFile(page, 'bad.csv', ['Date,Type,Topic', '2026-12-01,expense,Lunch'])
    await expect(page.getByText('Import failed: missing column: Amount')).toBeVisible()
    await expect(newRows(page)).toHaveCount(1) // just the empty row
  })
})
