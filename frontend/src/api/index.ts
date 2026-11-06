// Data access for the whole app. Right now every function reads src/mock/data.ts; the
// comment on each one names the real endpoint, so switching to the Go API (through the
// Vite /api proxy) only changes this file.
import { categories, notebooks, transactions } from '@/mock/data'
import type {
  Category,
  CategoryInput,
  Notebook,
  Transaction,
  TransactionFilter,
  TransactionInput,
  TransactionPage,
  TransactionSummary,
} from '@/types'

const PAGE_SIZE = 20 // backend default is 50; smaller here so infinite scroll is easy to see

function delay<T>(value: T, ms = 250): Promise<T> {
  return new Promise((resolve) => setTimeout(() => resolve(structuredClone(value)), ms))
}

/** GET /notebooks */
export function listNotebooks(): Promise<Notebook[]> {
  return delay(notebooks.filter((n) => !n.is_delete))
}

/**
 * POST /notebooks with { name }: 201 with the new notebook. 400 when the trimmed name is
 * blank or over 100 characters (handler/notebook.go bindName). Names need not be unique.
 * The mock trusts the caller, which trims and caps the name.
 */
export function createNotebook(name: string): Promise<Notebook> {
  const stamp = new Date().toISOString()
  const created: Notebook = {
    id: crypto.randomUUID(),
    user_id: notebooks[0]?.user_id ?? '',
    name: name.trim(),
    is_delete: false,
    created_at: stamp,
    updated_at: stamp,
  }
  notebooks.push(created)
  return delay(created)
}

/**
 * PUT /notebooks/:id with { name }: 200 with the updated notebook. 400 under the same name
 * rules as createNotebook, 404 when the notebook is missing, deleted or not the user's.
 */
export function updateNotebook(id: string, name: string): Promise<Notebook> {
  const nb = notebooks.find((n) => n.id === id && !n.is_delete)
  if (!nb) return new Promise((_, reject) => setTimeout(() => reject(new Error('notebook not found')), 250))
  nb.name = name.trim()
  nb.updated_at = new Date().toISOString()
  return delay(nb)
}

/**
 * DELETE /notebooks/:id: 204. 404 when the notebook is missing, already deleted or not the
 * user's. A soft delete; every transaction query joins on active notebooks, so the
 * notebook's transactions leave every list and summary with it. There is no restore yet.
 */
export function deleteNotebook(id: string): Promise<void> {
  const nb = notebooks.find((n) => n.id === id && !n.is_delete)
  if (!nb) return new Promise((_, reject) => setTimeout(() => reject(new Error('notebook not found')), 250))
  nb.is_delete = true
  nb.updated_at = new Date().toISOString()
  return delay(undefined)
}

/** GET /categories */
export function listCategories(): Promise<Category[]> {
  return delay(categories)
}

/**
 * POST /categories with { name, type, color }: 201 with the new category. 400 when the
 * trimmed name is blank or over 100 characters or the colour isn't one of the 12, and 409
 * "category name already taken" when an active category of the same type has that name
 * (unique index on user_id, type, name). The mock checks the name; the form covers the rest.
 */
export function createCategory(input: CategoryInput): Promise<Category> {
  const name = input.name.trim()
  if (categories.some((c) => !c.is_delete && c.type === input.type && c.name === name)) {
    return new Promise((_, reject) => setTimeout(() => reject(new Error('category name already taken')), 250))
  }
  const created: Category = {
    ...input,
    name,
    id: crypto.randomUUID(),
    user_id: categories[0]?.user_id ?? '',
    is_delete: false,
    created_at: new Date().toISOString(),
  }
  categories.push(created)
  return delay(created)
}

// The filters shared by both transaction reads. Query string: notebook_id (repeatable),
// category_id, from, to. category_id takes one id in the backend today; the Dashboard
// filters several, so it is planned to become repeatable too (_script/next-task.txt).
function matches(t: Transaction, f: TransactionFilter): boolean {
  if (t.is_delete) return false
  // The backend joins notebooks with is_delete = FALSE, so a deleted notebook's rows drop out.
  if (!notebooks.some((n) => n.id === t.notebook_id && !n.is_delete)) return false
  if (f.notebookIds?.length && !f.notebookIds.includes(t.notebook_id)) return false
  if (f.categoryIds?.length && !(t.category_id && f.categoryIds.includes(t.category_id))) return false
  const at = Date.parse(t.occurred_at)
  if (f.from && at < Date.parse(f.from)) return false
  if (f.to && at >= Date.parse(f.to)) return false
  return true
}

/**
 * GET /transactions?notebook_id=&notebook_id=&category_id=&from=&to=&limit=&cursor=
 * Newest first (occurred_at DESC, id DESC). The real cursor is opaque base64; the mock
 * uses the offset as a string, which is just as opaque to callers.
 */
export function listTransactions(params: TransactionFilter & { cursor?: string | null }): Promise<TransactionPage> {
  const rows = transactions
    .filter((t) => matches(t, params))
    .sort((a, b) => b.occurred_at.localeCompare(a.occurred_at) || b.id.localeCompare(a.id))
  const start = params.cursor ? Number(params.cursor) : 0
  const items = rows.slice(start, start + PAGE_SIZE)
  const next = start + PAGE_SIZE < rows.length ? String(start + PAGE_SIZE) : null
  return delay({ items, next_cursor: next })
}

/** GET /transactions/summary with the same filters as listTransactions (no paging). */
export function getTransactionSummary(filter: TransactionFilter): Promise<TransactionSummary> {
  let income = 0
  let expense = 0
  let count = 0
  for (const t of transactions) {
    if (!matches(t, filter)) continue
    if (t.type === 'income') income += t.amount
    else expense += t.amount
    count++
  }
  return delay({ income, expense, balance: income - expense, count })
}

/**
 * POST /notebooks/:id/transactions/batch with { items: [...] } (1 to 100), all or nothing:
 * 201 with the created rows in the same order. If any item is invalid nothing is saved and
 * the 400 body is { message, errors: [{ index, message }] }, one entry per invalid item, so
 * the grid can mark those rows. The mock below always succeeds.
 */
export function createTransactionsBatch(notebookId: string, items: TransactionInput[]): Promise<Transaction[]> {
  console.info('[mock] POST /notebooks/%s/transactions/batch', notebookId, { items })
  const stamp = new Date().toISOString()
  const created = items.map(
    (it): Transaction => ({
      ...it,
      id: crypto.randomUUID(),
      notebook_id: notebookId,
      source: 'manual',
      is_delete: false,
      created_at: stamp,
      updated_at: stamp,
    }),
  )
  transactions.push(...created)
  return delay(created, 400)
}
