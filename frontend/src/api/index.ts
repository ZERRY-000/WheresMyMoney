// Data access for the whole app: every call to the Go API goes through here. Requests use
// /api, which Vite proxies to the backend (vite.config.ts), so the page and the API share
// an origin and the httpOnly token cookie that /auth/login sets is sent with every call.
import type {
  Category,
  ChangesInput,
  ChangesResult,
  CategoryInput,
  Notebook,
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

async function request<T>(method: string, path: string, body?: unknown): Promise<T> {
  let res: Response
  try {
    res = await fetch(BASE + path, {
      method,
      credentials: 'same-origin',
      headers: body === undefined ? undefined : { 'Content-Type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
    })
  } catch {
    throw new ApiError(0, 'Cannot reach the server')
  }
  if (res.status === 204) return undefined as T
  // Error bodies are { message } (Echo), plus errors[] on the batch route. A proxy error
  // (API not running) has no JSON, so fall back to the status text.
  const data: unknown = await res.json().catch(() => null)
  if (!res.ok) {
    const { message, errors } = (data ?? {}) as { message?: string; errors?: ItemError[] }
    throw new ApiError(res.status, message || res.statusText || `HTTP ${res.status}`, errors ?? [])
  }
  return data as T
}

// --- auth ---------------------------------------------------------------------------------

/** POST /auth/register: 201 with the user. 400 on a bad field, 409 "email already taken". */
export function register(input: { username: string; email: string; password: string }): Promise<User> {
  return request('POST', '/auth/register', input)
}

/**
 * POST /auth/login: sets the token cookie (24 h). 401 "invalid email or password".
 * Register and login share a limit of 10 per minute per IP; past it, 429.
 */
export async function login(input: { email: string; password: string }): Promise<void> {
  await request('POST', '/auth/login', input) // the body's token is for non-browser clients
}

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

/**
 * POST /transactions/changes: saves new rows (each in its notebook), edited rows (every
 * field replaced, as PUT /transactions/:id) and deleted rows in one DB transaction, 1 to
 * 100 items in all. 200 with the saved rows, each list in the order sent. If anything is
 * wrong nothing is saved, and the ApiError's itemErrors lists every bad item by op and
 * index (bad field, notebook or transaction not found, category not the user's or of the
 * other type).
 */
export function saveChanges(changes: ChangesInput): Promise<ChangesResult> {
  return request('POST', '/transactions/changes', changes)
}
