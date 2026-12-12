// Import in the Management grid: a CSV file becomes new rows of the open notebook, which
// are checked and saved with the Save button like typed rows. Each test opens its own notebook.
import type { Page } from '@playwright/test'

import { expect, test, uniq } from './fixtures.ts'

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

    // the unknown name is offered for matching first; Skip adds the rows as they are
    const match = page.getByRole('dialog')
    await expect(match.getByRole('heading', { name: 'Match categories' })).toBeVisible()
    await match.getByRole('button', { name: 'Skip' }).click()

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

  test('unknown category names are matched once for all their rows, or created', async ({ page, api }) => {
    const nb = await api.createNotebook()
    const known = await api.createCategory({ type: 'expense' })
    const pay = await api.createCategory({ type: 'income' })
    const travel = uniq('Travel')
    const coffee = uniq('Coffee')
    await page.goto(`/management?nb=${nb.id}`)
    await expect(page.getByText('No transactions in this notebook yet.')).toBeVisible()

    await importFile(page, 'bank.csv', [
      'Date,Type,Category,Topic,Amount',
      `2026-12-01,expense,${travel},A,10`,
      `2026-12-02,expense,${travel.toLowerCase()},B,20`, // same name, other case: same group
      `2026-12-03,expense,${coffee},C,30`,
      `2026-12-04,expense,${known.name},D,40`, // matched already: not asked
      `2026-12-05,expense,${pay.name},E,50`, // the user's, but an income category
    ])

    const match = page.getByRole('dialog')
    await expect(match.getByRole('heading', { name: 'Match categories' })).toBeVisible()
    await expect(match.getByRole('row')).toHaveCount(4) // header + Travel, Coffee, the income name
    await expect(match.getByRole('row', { name: new RegExp(travel) }).getByRole('cell').nth(1)).toHaveText('2')
    // a new name starts as "create", the other type's name as "leave empty", with the reason
    await expect(match.getByLabel(`${coffee} (expense) becomes`)).toHaveValue('new')
    await expect(match.getByLabel(`${pay.name} (expense) becomes`)).toHaveValue('')
    await expect(match).toContainText(`“${pay.name}” is an income category`)

    await match.getByLabel(`${travel} (expense) becomes`).selectOption({ label: known.name })
    await match.getByRole('button', { name: 'Create 1 and apply' }).click()
    await expect(match).toBeHidden()

    // only the row left empty keeps its warning
    const rows = newRows(page)
    await expect(rows).toHaveCount(5)
    await expect(page.getByLabel(/^Check:/)).toHaveCount(1)
    await expect(rows.nth(4).getByLabel(new RegExp(`^Check: category "${pay.name}" is an income category`))).toBeVisible()

    await page.getByRole('button', { name: /^Save/ }).click()
    const save = page.getByRole('dialog')
    await save.getByRole('button', { name: 'Save', exact: true }).click()
    await expect(save).toBeHidden()

    const saved = await api.listTransactions(nb)
    const byTopic = Object.fromEntries(saved.map((t) => [t.topic, t.category_id]))
    expect(byTopic.C).not.toBeNull()
    api.deleteLater(byTopic.C!)
    expect(await api.getCategory(byTopic.C!)).toMatchObject({ name: coffee, type: 'expense' })
    expect(byTopic).toEqual({ A: known.id, B: known.id, C: byTopic.C, D: known.id, E: null })
  })

  test("Match categories' bar fills the clicked name, and its + makes a category on a page with Back", async ({ page, api }) => {
    const nb = await api.createNotebook()
    const known = await api.createCategory({ type: 'expense' })
    const travel = uniq('Travel')
    const hotel = uniq('Hotel')
    const mine = uniq('Trip')
    await page.goto(`/management?nb=${nb.id}`)
    await expect(page.getByText('No transactions in this notebook yet.')).toBeVisible()

    await importFile(page, 'bank.csv', [
      'Date,Type,Category,Topic,Amount',
      `2026-12-01,expense,${travel},A,10`,
      `2026-12-02,expense,${hotel},B,20`,
    ])
    const dialog = page.getByRole('dialog')
    await expect(dialog.getByRole('heading', { name: 'Match categories' })).toBeVisible()

    // click a name, then a chip: that name becomes the category
    await dialog.getByRole('row', { name: new RegExp(hotel) }).getByRole('cell').first().click()
    await dialog.getByRole('button', { name: known.name, exact: true }).click()
    await expect(dialog.getByLabel(`${hotel} (expense) becomes`)).toHaveValue(known.id)
    await expect(dialog.getByRole('button', { name: known.name, exact: true })).toHaveAttribute('aria-pressed', 'true')

    // + opens the create page with the clicked name; Back and Esc only go back to the table
    await dialog.getByRole('row', { name: new RegExp(travel) }).getByRole('cell').first().click()
    await dialog.getByRole('button', { name: 'New expense category' }).click()
    await expect(dialog.getByLabel('Name')).toHaveValue(travel)
    await dialog.getByRole('button', { name: 'Back' }).click()
    await expect(dialog.getByRole('heading', { name: 'Match categories' })).toBeVisible()
    await dialog.getByRole('button', { name: 'New expense category' }).click()
    await page.keyboard.press('Escape')
    await expect(dialog.getByRole('heading', { name: 'Match categories' })).toBeVisible()
    await expect(dialog.getByLabel(`${hotel} (expense) becomes`)).toHaveValue(known.id) // choices kept

    // create one with my own name: back on the table, the clicked name gets it
    await dialog.getByRole('button', { name: 'New expense category' }).click()
    await dialog.getByLabel('Name').fill(mine)
    await dialog.getByRole('button', { name: 'Create' }).click()
    await expect(dialog.getByRole('heading', { name: 'Match categories' })).toBeVisible()
    await expect(dialog.getByRole('button', { name: mine, exact: true })).toHaveAttribute('aria-pressed', 'true')
    const mineId = await dialog.getByLabel(`${travel} (expense) becomes`).inputValue()
    api.deleteLater(mineId)
    expect(await api.getCategory(mineId)).toMatchObject({ name: mine, type: 'expense' })

    await dialog.getByRole('button', { name: 'Apply', exact: true }).click()
    await expect(dialog).toBeHidden()
    await expect(page.getByLabel(/^Check:/)).toHaveCount(0)

    await page.getByRole('button', { name: /^Save/ }).click()
    const save = page.getByRole('dialog')
    await save.getByRole('button', { name: 'Save', exact: true }).click()
    await expect(save).toBeHidden()
    const byTopic = Object.fromEntries((await api.listTransactions(nb)).map((t) => [t.topic, t.category_id]))
    expect(byTopic).toEqual({ A: mineId, B: known.id })
  })

  test('closing Match categories cancels the import', async ({ page, api }) => {
    const nb = await api.createNotebook()
    await page.goto(`/management?nb=${nb.id}`)
    await importFile(page, 'bank.csv', ['Date,Type,Category,Topic,Amount', `2026-12-01,expense,${uniq('Nope')},A,10`])
    const match = page.getByRole('dialog')
    await expect(match.getByRole('heading', { name: 'Match categories' })).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(match).toBeHidden()
    await expect(page.getByText('Import of bank.csv cancelled')).toBeVisible()
    await expect(newRows(page)).toHaveCount(1) // just the empty row
  })

  test('a file without a needed column is refused with the reason', async ({ page, api }) => {
    const nb = await api.createNotebook()
    await page.goto(`/management?nb=${nb.id}`)
    await importFile(page, 'bad.csv', ['Date,Type,Topic', '2026-12-01,expense,Lunch'])
    await expect(page.getByText('Import failed: missing column: Amount')).toBeVisible()
    await expect(newRows(page)).toHaveCount(1) // just the empty row
  })
})
