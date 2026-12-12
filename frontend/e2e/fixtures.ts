// Shared test setup: `test` and `expect` with an `api` fixture that makes data through the
// real API, so a spec only clicks through the part it is about. It calls the API with
// page.request, which shares the page's cookie (the run user from auth.setup.ts).
// Everything it creates is deleted after the test, and every name is unique, so tests can
// run in parallel and the suite can run again on the same database.
import path from 'node:path'

import { test as base, expect, type APIRequestContext, type APIResponse } from '@playwright/test'

export { expect }

const AUTH_DIR = path.join(import.meta.dirname, '.auth')
/** The run user's cookie (storageState); playwright.config.ts points at the same file. */
export const AUTH_FILE = path.join(AUTH_DIR, 'user.json')
/** The run user's email and password, for login.spec.ts. */
export const RUN_USER_FILE = path.join(AUTH_DIR, 'run-user.json')

export type TxType = 'income' | 'expense'

// The fields the tests use, from src/types.ts (which can't be imported here: it uses the @/ alias).
export interface Notebook {
  id: string
  name: string
}
export interface Category {
  id: string
  name: string
  type: TxType
  color: string
}
export interface Transaction {
  id: string
  notebook_id: string
  category_id: string | null
  type: TxType
  topic: string
  detail: string | null
  amount: number // satang
  occurred_at: string
  source: 'manual' | 'import'
}

/** One row to create; amount in satang, day YYYY-MM-DD (Thai time, noon by default). */
export interface TxSpec {
  topic: string
  amount: number
  type?: TxType
  category?: Category | null
  day?: string
  detail?: string
}

/** A name no other test (or earlier run) uses: categories must be unique per type. */
export function uniq(prefix: string): string {
  return `${prefix}-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`
}

/** Today as YYYY-MM-DD in Thai time, the zone the app and the API's export use. */
export function bangkokToday(): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Bangkok' }).format(new Date())
}

/** RFC 3339 for a Thai-time day and hour. */
export function onDay(day: string, hour = 12): string {
  return `${day}T${String(hour).padStart(2, '0')}:00:00+07:00`
}

/** Throws with the API's message, so a failed setup step says why. */
export async function ok(res: APIResponse | Promise<APIResponse>): Promise<APIResponse> {
  const r = await res
  if (!r.ok()) throw new Error(`${r.url()} -> ${r.status()} ${await r.text()}`)
  return r
}

export interface Api {
  createNotebook(prefix?: string): Promise<Notebook>
  createCategory(input?: { type?: TxType; color?: string; name?: string }): Promise<Category>
  /** POST /transactions/changes; returns the rows in the order given. */
  createTransactions(notebook: Notebook, rows: TxSpec[]): Promise<Transaction[]>
  /** Every saved row of a notebook (one page is enough for a test). */
  listTransactions(notebook: Notebook): Promise<Transaction[]>
  getCategory(id: string): Promise<Category>
  /** Deletes after the test a category the app created (e.g. Import's Match categories). */
  deleteLater(categoryId: string): void
}

function makeApi(request: APIRequestContext, created: { notebooks: string[]; categories: string[] }): Api {
  return {
    async createNotebook(prefix = 'nb') {
      const nb: Notebook = await (await ok(request.post('/api/notebooks', { data: { name: uniq(prefix) } }))).json()
      created.notebooks.push(nb.id)
      return nb
    },
    async createCategory({ type = 'expense', color = 'red', name } = {}) {
      const res = await ok(request.post('/api/categories', { data: { name: name ?? uniq('cat'), type, color } }))
      const c: Category = await res.json()
      created.categories.push(c.id)
      return c
    },
    async createTransactions(notebook, rows) {
      const create = rows.map((r) => ({
        notebook_id: notebook.id,
        category_id: r.category?.id ?? null,
        type: r.type ?? r.category?.type ?? 'expense',
        topic: r.topic,
        detail: r.detail ?? null,
        amount: r.amount,
        occurred_at: onDay(r.day ?? bangkokToday()),
      }))
      const res = await ok(request.post('/api/transactions/changes', { data: { create, update: [], delete: [] } }))
      return ((await res.json()) as { created: Transaction[] }).created
    },
    async listTransactions(notebook) {
      const res = await ok(request.get(`/api/transactions?notebook_id=${notebook.id}`))
      return ((await res.json()) as { items: Transaction[] }).items
    },
    async getCategory(id) {
      return (await ok(request.get(`/api/categories/${id}`))).json()
    },
    deleteLater(categoryId) {
      created.categories.push(categoryId)
    },
  }
}

export const test = base.extend<{ api: Api }>({
  // (`provide` is Playwright's `use`, renamed: the React hooks lint rule reads `use` as a hook)
  api: async ({ page }, provide) => {
    const created = { notebooks: [] as string[], categories: [] as string[] }
    await provide(makeApi(page.request, created))
    // A test may have deleted some itself (404), or logged out (401): both are fine here.
    // Deleting a notebook takes its transactions with it.
    for (const id of created.categories) await page.request.delete(`/api/categories/${id}`)
    for (const id of created.notebooks) await page.request.delete(`/api/notebooks/${id}`)
  },
})
