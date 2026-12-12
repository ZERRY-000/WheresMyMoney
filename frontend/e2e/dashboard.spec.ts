// Dashboard: the Total row and the CSV export follow the picked notebooks, categories and
// days. The data sits on a fixed past day opened through the URL (?from=&to=), so the
// sums don't depend on today's date. Amounts in the API are satang; the page shows baht.
import { readFileSync } from 'node:fs'

import type { Page } from '@playwright/test'

import { bangkokToday, expect, test, type Api, type Category, type Notebook } from './fixtures.ts'

const DAY = '2026-03-10'
const NEXT_DAY = '2026-03-11'
const MINUS = '−' // U+2212, what the page prints for expenses and a negative balance

// A: 120.00 (C), 50.25 (none), 77.00 (C, the next day: outside the range)
// B: 30.00 (C), +500.00 income (none)
// X: 999.00 (C), never picked
async function makeData(api: Api) {
  const c = await api.createCategory({ type: 'expense' })
  const [a, b, x] = [await api.createNotebook('nb-a'), await api.createNotebook('nb-b'), await api.createNotebook('nb-x')]
  await api.createTransactions(a, [
    { topic: 'a-food', amount: 12000, category: c, day: DAY },
    { topic: 'a-misc', amount: 5025, day: DAY },
    { topic: 'a-tomorrow', amount: 7700, category: c, day: NEXT_DAY },
  ])
  await api.createTransactions(b, [
    { topic: 'b-food', amount: 3000, category: c, day: DAY },
    { topic: 'b-salary', amount: 50000, type: 'income', day: DAY },
  ])
  await api.createTransactions(x, [{ topic: 'x-food', amount: 99900, category: c, day: DAY }])
  return { a, b, x, c }
}

const pick = (page: Page, item: Notebook | Category) => page.getByRole('button', { name: item.name, exact: true }).click()
const totalRow = (page: Page) => page.getByRole('row').filter({ hasText: /^Total/ })

async function expectTotal(page: Page, t: { rows: number; income: string; expense: string; balance: string }) {
  const total = totalRow(page)
  await expect(total).toContainText(`${t.rows} rows`)
  await expect(total).toContainText(`Income +${t.income}`)
  await expect(total).toContainText(`Expense ${MINUS}${t.expense}`)
  await expect(total.getByRole('cell').last()).toHaveText(t.balance)
}

test.describe('Dashboard', () => {
  test('the Total row follows the notebooks, category and days picked', async ({ page, api }) => {
    const { a, b, c } = await makeData(api)
    await page.goto(`/dashboard?from=${DAY}&to=${DAY}`)
    await pick(page, a)
    await pick(page, b)
    await pick(page, c)

    // A and B, category C, on DAY: 120.00 + 30.00
    await expectTotal(page, { rows: 2, income: '0.00', expense: '150.00', balance: `${MINUS}150.00` })
    await expect(page.getByRole('cell', { name: 'a-food' })).toBeVisible()
    await expect(page.getByRole('cell', { name: 'x-food' })).toHaveCount(0) // X isn't picked
    await expect(page.getByRole('cell', { name: 'a-tomorrow' })).toHaveCount(0) // outside the days

    // no category filter: the uncategorized rows come in
    await page.getByRole('button', { name: 'Clear (1)' }).click()
    await expectTotal(page, { rows: 4, income: '500.00', expense: '200.25', balance: '+299.75' })

    // drop B: only A's two rows on DAY
    await pick(page, b)
    await expectTotal(page, { rows: 2, income: '0.00', expense: '170.25', balance: `${MINUS}170.25` })
  })

  test('CSV downloads the rows shown', async ({ page, api }) => {
    const { a, b } = await makeData(api)
    await page.goto(`/dashboard?from=${DAY}&to=${DAY}`)
    await pick(page, a)
    await pick(page, b)
    await expectTotal(page, { rows: 4, income: '500.00', expense: '200.25', balance: '+299.75' })

    const downloading = page.waitForEvent('download')
    await page.getByRole('button', { name: 'CSV' }).click()
    const download = await downloading

    // the API names the file after today in Thai time
    expect(download.suggestedFilename()).toBe(`transactions-${bangkokToday().replaceAll('-', '')}.csv`)
    const lines = readFileSync(await download.path(), 'utf8')
      .replace(/^﻿/, '') // the BOM that makes Excel read UTF-8
      .split(/\r?\n/)
      .filter(Boolean)
    expect(lines[0]).toBe('Date,Notebook,Type,Category,Topic,Detail,Amount')
    expect(lines).toHaveLength(5)
    for (const topic of ['a-food', 'a-misc', 'b-food', 'b-salary']) expect(lines.some((l) => l.includes(topic))).toBe(true)
  })

  test('Graph shows the totals per category and per day', async ({ page, api }) => {
    const { a, b, c } = await makeData(api)
    // DAY and NEXT_DAY, so the bars cover two days and a-tomorrow counts
    await page.goto(`/dashboard?nb=${a.id}&nb=${b.id}&from=${DAY}&to=${NEXT_DAY}&view=graph`)

    const donut = page.getByRole('region', { name: 'Expense by category' })
    await expect(donut).toContainText(`${MINUS}277.25`) // 120 + 77 + 30 in C, 50.25 without
    const expenses = donut.getByRole('list', { name: 'expense by category' }).getByRole('listitem')
    await expect(expenses).toHaveCount(2)
    await expect(expenses.first()).toContainText(c.name)
    await expect(expenses.first()).toContainText('227.00')
    await expect(expenses.first()).toContainText('82%')
    await expect(expenses.last()).toContainText('No category')
    await expect(expenses.last()).toContainText('50.25')

    await donut.getByRole('button', { name: 'income', exact: true }).click()
    const income = page.getByRole('region', { name: 'Income by category' })
    await expect(income).toContainText('+500.00')
    await expect(income.getByRole('listitem')).toHaveCount(1)

    const bars = page.getByRole('region', { name: 'Income and expense per day' })
    await expect(bars).toContainText('10 Mar')
    await expect(bars).toContainText('11 Mar')
    await expect(bars.locator('path.recharts-rectangle')).toHaveCount(3) // income and expense on the 10th, expense on the 11th
  })
})
