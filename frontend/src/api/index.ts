// Data access for the whole app: every call to the Go API goes through here. Requests use
// /api, which Vite proxies to the backend (vite.config.ts), so the page and the API share
// an origin and the httpOnly token cookie that /auth/login sets is sent with every call.
import type {
  Category,
  ChangesInput,
  ChangesResult,
  CategoryInput,
  CategoryTotal,
  ImportResult,
  Notebook,
  PeriodTotal,
  PeriodUnit,
  TransactionFilter,
  TransactionPage,
  TransactionSummary,
  User,
} from '@/types'

const BASE = '/api'

/**
 * One entry of a 400 from POST /transactions/changes: the item at `index` of the `op`
 * list (create, update or delete) is invalid.
 */
export interface ItemError {
  op: 'create' | 'update' | 'delete'
  index: number
  message: string
}

/**
 * A non-2xx answer. `message` is the backend's own text ("email already taken",
 * "invalid email or password", ...), so callers can show it as is.
 */
export class ApiError extends Error {
  readonly status: number
  readonly itemErrors: ItemError[]

  constructor(status: number, message: string, itemErrors: ItemError[] = []) {
    super(message)
    this.name = 'ApiError'
    this.status = status
    this.itemErrors = itemErrors
  }
}

export const isUnauthorized = (err: unknown) => err instanceof ApiError && err.status === 401

// Sends one call and returns the response only when it is 2xx; anything else becomes an
// ApiError. Shared by request() (JSON) and exportTransactions() (a file). A FormData body
// (a file upload) is sent as is: the browser sets its multipart Content-Type.
async function send(method: string, path: string, body?: unknown): Promise<Response> {
  const isForm = body instanceof FormData
  let res: Response
  try {
    res = await fetch(BASE + path, {
      method,
      credentials: 'same-origin',
      headers: body === undefined || isForm ? undefined : { 'Content-Type': 'application/json' },
      body: body === undefined ? undefined : isForm ? body : JSON.stringify(body),
    })
  } catch {
    throw new ApiError(0, 'Cannot reach the server')
  }
  if (!res.ok) {
    // Error bodies are { message } (Echo), plus errors[] on the batch route. A proxy error
    // (API not running) has no JSON, so fall back to the status text. The Vercel Firewall's
    // 429 is { error: { message } } and HTTP/2 has no status text, so it gets its own message.
    const data: unknown = await res.json().catch(() => null)
    const { message, errors } = (data ?? {}) as { message?: string; errors?: ItemError[] }
    const fallback = res.status === 429 ? 'Too many attempts. Please wait a minute and try again.' : res.statusText
    throw new ApiError(res.status, message || fallback || `HTTP ${res.status}`, errors ?? [])
  }
  return res
}

async function request<T>(method: string, path: string, body?: unknown): Promise<T> {
  const res = await send(method, path, body)
  if (res.status === 204) return undefined as T
  return (await res.json().catch(() => null)) as T
}

// --- auth ---------------------------------------------------------------------------------

/** POST /auth/register: 201 with the user. 400 on a bad field, 409 "email already taken". */
export function register(input: { username: string; email: string; password: string }): Promise<User> {
  return request('POST', '/auth/register', input)
}

/**
 * POST /auth/login: sets the token cookie (24 h). 401 "invalid email or password".
 * Register and login: 10 per minute per IP (Vercel Firewall), 60 per minute shared (API), and
 * 10 failed logins per 15 minutes per email unless this browser logged in to it before
 * (the `device` cookie). Past any of them, 429.
 */
export async function login(input: { email: string; password: string }): Promise<void> {
  await request('POST', '/auth/login', input) // the body's token is for non-browser clients
}

/**
 * Sign in with Google is on only when the API has a Google OAuth client (GOOGLE_CLIENT_ID)
 * and this build was told so (VITE_GOOGLE_LOGIN=true); off, the Google buttons are hidden.
 */
export const GOOGLE_LOGIN_ENABLED = import.meta.env.VITE_GOOGLE_LOGIN === 'true'

/**
 * GET /auth/google/login: not a fetch but a page the browser goes to (a link). The API sends
 * it to Google and, when Google sends it back, sets the token cookie and redirects to
 * /management, or to /login?error=<code> (see features/auth/GoogleButton).
 */
export const GOOGLE_LOGIN_URL = `${BASE}/auth/google/login`

/**
 * GET /auth/google/link (logged in): like GOOGLE_LOGIN_URL, but links the Google account to
 * the logged-in user and comes back to /account?google=linked or /account?error=<code>.
 */
export const GOOGLE_LINK_URL = `${BASE}/auth/google/link`

/** POST /auth/logout: clears the cookie. Always 204. */
export function logout(): Promise<void> {
  return request('POST', '/auth/logout')
}

/** Query key of getMe; RequireAuth reads it and App.tsx refetches it after any 401. */
export const ME_KEY = ['me'] as const

/** GET /users/me: the logged-in user, or 401 when there is no valid token. */
export function getMe(): Promise<User> {
  return request('GET', '/users/me')
}

/**
 * PUT /users/me with only the fields that change: 200 with the user. 400 on an empty
 * username or a bad email, 409 "email already taken".
 */
export function updateMe(input: { username?: string; email?: string }): Promise<User> {
  return request('PUT', '/users/me', input)
}

/**
 * PUT /users/me/password: changes the password, or sets one for a user who has none (signed up
 * with Google; current_password is left out). 200 with a new token cookie: the change logs out
 * every other session, this one gets a fresh token. 400 when the new one isn't 8-72 characters
 * (bytes, as on register), 403 "current password is wrong".
 */
export async function changePassword(input: { current_password?: string; new_password: string }): Promise<void> {
  await request('PUT', '/users/me/password', input)
}

/**
 * DELETE /users/me: 204. A soft delete; the user's token stops working at once (the JWT
 * middleware checks the user still exists), and their data goes with them.
 */
export function deleteMe(): Promise<void> {
  return request('DELETE', '/users/me')
}

// --- notebooks ----------------------------------------------------------------------------

/** GET /notebooks: the user's active notebooks. */
export function listNotebooks(): Promise<Notebook[]> {
  return request('GET', '/notebooks')
}

/**
 * POST /notebooks with { name }: 201 with the new notebook. 400 when the trimmed name is
 * blank or over 100 characters (handler/notebook.go bindName). Names need not be unique.
 */
export function createNotebook(name: string): Promise<Notebook> {
  return request('POST', '/notebooks', { name: name.trim() })
}

/**
 * PUT /notebooks/:id with { name }: 200 with the updated notebook. 400 under the same name
 * rules as createNotebook, 404 when the notebook is missing, deleted or not the user's.
 */
export function updateNotebook(id: string, name: string): Promise<Notebook> {
  return request('PUT', `/notebooks/${encodeURIComponent(id)}`, { name: name.trim() })
}

/**
 * DELETE /notebooks/:id: 204. 404 when the notebook is missing, already deleted or not the
 * user's. A soft delete; every transaction query joins on active notebooks, so the
 * notebook's transactions leave every list and summary with it. There is no restore yet.
 */
export function deleteNotebook(id: string): Promise<void> {
  return request('DELETE', `/notebooks/${encodeURIComponent(id)}`)
}

// --- categories ---------------------------------------------------------------------------

/** GET /categories: the user's active categories, both types. */
export function listCategories(): Promise<Category[]> {
  return request('GET', '/categories')
}

/**
 * POST /categories with { name, type, color }: 201 with the new category. 400 when the
 * trimmed name is blank or over 100 characters or the colour isn't one of the 12, and 409
 * "category name already taken" when an active category of the same type has that name.
 */
export function createCategory(input: CategoryInput): Promise<Category> {
  return request('POST', '/categories', { ...input, name: input.name.trim() })
}

/**
 * PUT /categories/:id with { name, color }: 200 with the updated category. The same 400s
 * and 409 as create, and 404 when it's missing, deleted or not the user's. No type: a
 * category's type can't change. Transactions point at it by id, so they follow the rename.
 */
export function updateCategory(id: string, input: Pick<CategoryInput, 'name' | 'color'>): Promise<Category> {
  return request('PUT', `/categories/${encodeURIComponent(id)}`, { ...input, name: input.name.trim() })
}

/**
 * DELETE /categories/:id: 204. 404 when it's missing, already deleted or not the user's.
 * A soft delete; in the same DB transaction its transactions get category_id = null, so
 * they stay in every list and total as uncategorized rows. There is no restore yet.
 */
export function deleteCategory(id: string): Promise<void> {
  return request('DELETE', `/categories/${encodeURIComponent(id)}`)
}

// --- transactions -------------------------------------------------------------------------

// The filters shared by the transaction reads. notebook_id and category_id repeat (any of
// them matches; with category_id set, uncategorized rows drop out); from is inclusive and
// to exclusive, both RFC 3339. URLSearchParams encodes the "+" of "+07:00" as %2B.
function filterQuery(f: TransactionFilter): URLSearchParams {
  const q = new URLSearchParams()
  for (const id of f.notebookIds ?? []) q.append('notebook_id', id)
  for (const id of f.categoryIds ?? []) q.append('category_id', id)
  if (f.from) q.set('from', f.from)
  if (f.to) q.set('to', f.to)
  return q
}

/**
 * GET /transactions?notebook_id=&category_id=&from=&to=&cursor=: one page (50 rows, the
 * backend default), newest first (occurred_at DESC, id DESC). next_cursor is opaque; send
 * it back for the next page. 404 when a notebook_id isn't one of the user's.
 */
export function listTransactions(params: TransactionFilter & { cursor?: string | null }): Promise<TransactionPage> {
  const q = filterQuery(params)
  if (params.cursor) q.set('cursor', params.cursor)
  return request('GET', `/transactions?${q}`)
}

/** GET /transactions/summary with the same filters as listTransactions (no paging). */
export function getTransactionSummary(filter: TransactionFilter): Promise<TransactionSummary> {
  return request('GET', `/transactions/summary?${filterQuery(filter)}`)
}

/** GET /transactions/summary/categories with the same filters: totals per category and type, largest first. */
export function getTotalsByCategory(filter: TransactionFilter): Promise<CategoryTotal[]> {
  return request('GET', `/transactions/summary/categories?${filterQuery(filter)}`)
}

/**
 * GET /transactions/summary/periods with the same filters plus unit: income and expense
 * per day or month (Thai time), oldest first. Empty periods are left out.
 */
export function getTotalsByPeriod(filter: TransactionFilter, unit: PeriodUnit): Promise<PeriodTotal[]> {
  const q = filterQuery(filter)
  q.set('unit', unit)
  return request('GET', `/transactions/summary/periods?${q}`)
}

/**
 * GET /transactions/export with the same filters plus format: every matching row as a CSV
 * or XLSX file, which the browser then saves. A fetch rather than a plain link, so a 400
 * or 401 comes back as an ApiError (a toast) instead of a page of JSON.
 */
export async function exportTransactions(filter: TransactionFilter, format: 'csv' | 'xlsx'): Promise<void> {
  const q = filterQuery(filter)
  q.set('format', format)
  const res = await send('GET', `/transactions/export?${q}`)
  const blob = await res.blob()
  // The backend names it (transactions-YYYYMMDD.csv, in Thai time); the header is readable
  // here because the page and the API share an origin.
  const name = /filename="([^"]+)"/.exec(res.headers.get('Content-Disposition') ?? '')?.[1] ?? `transactions.${format}`

  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = name
  document.body.append(a) // Firefox only clicks a link that is in the page
  a.click()
  a.remove()
  // Some browsers read the URL after click() returns, so free it a moment later.
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

/**
 * POST /notebooks/:id/transactions/import: reads a .csv or .xlsx file (up to 1 MB and 500
 * rows, the export format) and returns its rows as transaction bodies, plus the rows it
 * couldn't read. Nothing is saved. 400 for a file it can't use at all (wrong type, missing
 * column, no rows, too many rows), 404 if the notebook isn't the user's, 413 over 1 MB.
 */
export function importTransactions(notebookId: string, file: File): Promise<ImportResult> {
  const form = new FormData()
  form.append('file', file)
  return request('POST', `/notebooks/${notebookId}/transactions/import`, form)
}

/**
 * POST /notebooks/:id/transactions/extract: an AI model (Gemini) reads transactions out of a
 * note, a picture (JPEG, PNG, WebP) or a PDF, up to 4 MB, and answers like import: the rows
 * as transaction bodies (row = position in the model's list) plus the ones that failed the
 * checks. Nothing is saved. 400 for nothing sent or a file of another type, 404 if the
 * notebook isn't the user's, 413 over 4 MB, 429 past 10 a minute or the model's free quota,
 * 502 when the model fails, 503 when the server has no Gemini key. eachItem: a receipt gives
 * one row per item bought instead of one row for its total.
 */
export function extractTransactions(notebookId: string, input: { text: string; file: File | null; eachItem: boolean }): Promise<ImportResult> {
  const form = new FormData()
  if (input.text.trim()) form.append('text', input.text)
  if (input.file) form.append('file', input.file)
  if (input.eachItem) form.append('each_item', 'true') // a receipt: a row per item, not one for its total
  return request('POST', `/notebooks/${notebookId}/transactions/extract`, form)
}

/**
 * POST /transactions/changes: saves new rows (each in its notebook), edited rows (every
 * field replaced, as PUT /transactions/:id) and deleted rows in one DB transaction, 1 to
 * 500 items in all. 200 with the saved rows, each list in the order sent. If anything is
 * wrong nothing is saved, and the ApiError's itemErrors lists every bad item by op and
 * index (bad field, notebook or transaction not found, category not the user's or of the
 * other type).
 */
export function saveChanges(changes: ChangesInput): Promise<ChangesResult> {
  return request('POST', '/transactions/changes', changes)
}
