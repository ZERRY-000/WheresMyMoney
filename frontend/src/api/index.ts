// Data access for the whole app. Right now every function reads src/mock/data.ts; the
// comment on each one names the real endpoint, so switching to the Go API (through the
// Vite /api proxy) only changes this file.
import { categories, notebooks, transactions } from '@/mock/data'
import type { Category, Notebook, Transaction, TransactionInput, TransactionPage } from '@/types'

const PAGE_SIZE = 20 // backend default is 50; smaller here so infinite scroll is easy to see

function delay<T>(value: T, ms = 250): Promise<T> {
  return new Promise((resolve) => setTimeout(() => resolve(structuredClone(value)), ms))
}

/** GET /notebooks */
export function listNotebooks(): Promise<Notebook[]> {
  return delay(notebooks)
}

/** GET /categories */
export function listCategories(): Promise<Category[]> {
  return delay(categories)
}

/**
 * GET /transactions?notebook_id=&limit=&cursor=
 * Newest first (occurred_at DESC, id DESC). The real cursor is opaque base64; the mock
 * uses the offset as a string, which is just as opaque to callers.
 */
export function listTransactions(params: { notebookId: string; cursor?: string | null }): Promise<TransactionPage> {
  const rows = transactions
    .filter((t) => t.notebook_id === params.notebookId && !t.is_delete)
    .sort((a, b) => b.occurred_at.localeCompare(a.occurred_at) || b.id.localeCompare(a.id))
  const start = params.cursor ? Number(params.cursor) : 0
  const items = rows.slice(start, start + PAGE_SIZE)
  const next = start + PAGE_SIZE < rows.length ? String(start + PAGE_SIZE) : null
  return delay({ items, next_cursor: next })
}

/**
 * Planned: POST /notebooks/:id/transactions/batch with { items: [...] }, all-or-nothing,
 * 201 with the created rows (see _script/next-task.txt). Not in the backend yet.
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
