// Renaming, recolouring and deleting a category from the category bar's Edit mode.
// Runs on the Dashboard, where the table's category cell is plain text (Management's
// cell also holds a <select> whose options would match any name).
import type { Page } from '@playwright/test'

import { expect, test, type Api } from './fixtures.ts'

const DAY = '2026-03-12'

// One notebook with one transaction in a fresh category, opened on the Dashboard.
async function openWithCategory(page: Page, api: Api) {
  const cat = await api.createCategory({ type: 'expense', color: 'red' })
  const nb = await api.createNotebook()
  const topic = `uses-${cat.name}`
  await api.createTransactions(nb, [{ topic, amount: 4200, category: cat, day: DAY }])
  await page.goto(`/dashboard?nb=${nb.id}&from=${DAY}&to=${DAY}`)
  const categoryCell = page.getByRole('row').filter({ hasText: topic }).getByRole('cell').nth(3)
  await expect(categoryCell).toHaveText(cat.name)
  await page.getByRole('button', { name: 'Edit', exact: true }).click()
  return { cat, categoryCell }
}

test.describe('Categories', () => {
  test('a rename shows on the transactions that use it', async ({ page, api }) => {
    const { cat, categoryCell } = await openWithCategory(page, api)
    const newName = `renamed-${cat.name}`

    await page.getByRole('button', { name: `Edit ${cat.name}` }).click()
    const dialog = page.getByRole('dialog')
    await dialog.getByLabel('Name').fill(newName)
    await dialog.getByRole('button', { name: 'Save' }).click()

    await expect(dialog).toBeHidden()
    await expect(categoryCell).toHaveText(newName)
  })

  test('a new colour shows on the chip', async ({ page, api }) => {
    const { cat } = await openWithCategory(page, api)

    await page.getByRole('button', { name: `Edit ${cat.name}` }).click()
    const dialog = page.getByRole('dialog')
    // the radio itself is sr-only; a person clicks the coloured square, its <label>
    const blue = dialog.getByRole('radio', { name: 'blue' })
    await dialog.locator('label').filter({ has: page.getByRole('radio', { name: 'blue' }) }).click()
    await expect(blue).toBeChecked()
    await dialog.getByRole('button', { name: 'Save' }).click()
    await expect(dialog).toBeHidden()
    await page.getByRole('button', { name: 'Done' }).click()

    // blue's highlight in src/lib/colors.ts (#d6e5fd)
    await expect(page.getByRole('button', { name: cat.name, exact: true })).toHaveCSS('background-color', 'rgb(214, 229, 253)')
    expect((await api.getCategory(cat.id)).color).toBe('blue')
  })

  test('deleting it leaves its transactions uncategorized ("—")', async ({ page, api }) => {
    const { cat, categoryCell } = await openWithCategory(page, api)

    await page.getByRole('button', { name: `Delete ${cat.name}` }).click()
    const dialog = page.getByRole('dialog')
    await dialog.getByRole('button', { name: 'Delete', exact: true }).click()

    await expect(dialog).toBeHidden()
    await expect(categoryCell).toHaveText('—')
    // the transaction itself stays in the list and the total
    await expect(page.getByRole('row').filter({ hasText: /^Total/ })).toContainText('1 row')
  })
})
