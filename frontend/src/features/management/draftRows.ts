// State of the unsaved rows in the Management grid, kept per notebook so switching
// notebooks doesn't throw away what was typed.
import { toDayKey, todayKey } from '@/lib/date'
import { formatSatang, parseBaht } from '@/lib/money'
import type { Category, ImportItem, Transaction, TransactionInput, TxSource, TxType } from '@/types'

export const FIELDS = ['date', 'type', 'category', 'topic', 'detail', 'amount'] as const
export type Field = (typeof FIELDS)[number]

export interface DraftRow {
  key: string // client-only id, never sent
  date: string // YYYY-MM-DD from <input type="date">
  type: TxType | ''
  categoryId: string | null
  topic: string
  detail: string
  amount: string // what the user typed, in baht
  touched: Partial<Record<Field, boolean>>
  // Why the backend rejected this row on the last save (POST .../batch errors[].message).
  // Cleared as soon as the row is edited.
  serverError?: string
  // Rows read from a file (Import): saved with this source, at the file's time of day
  // (occurredAt, RFC 3339) while the date isn't changed, and showing what to check
  // (warning) until a category is picked.
  source?: TxSource
  occurredAt?: string
  warning?: string
}

export type DraftState = Record<string, DraftRow[]> // notebook id -> rows

export type DraftAction =
  | { kind: 'add'; notebookId: string; row?: Partial<DraftRow> }
  | { kind: 'addMany'; notebookId: string; rows: Partial<DraftRow>[] } // an imported file; replaces the empty rows
  | { kind: 'update'; notebookId: string; key: string; patch: Partial<DraftRow> }
  | { kind: 'touch'; notebookId: string; key: string; field: Field }
  | { kind: 'touchAll'; notebookId: string }
  | { kind: 'remove'; notebookId: string; key: string }
  | { kind: 'removeMany'; notebookId: string; keys: string[] }
  | { kind: 'rejected'; notebookId: string; errors: { key: string; message: string }[] } // a batch save's 400
  | { kind: 'drop'; notebookId: string } // the notebook was deleted: forget all its rows

export function newRow(partial: Partial<DraftRow> = {}): DraftRow {
  return {
    key: crypto.randomUUID(),
    date: todayKey(),
    type: '',
    categoryId: null,
    topic: '',
    detail: '',
    amount: '',
    touched: {},
    ...partial,
  }
}

export function draftReducer(state: DraftState, a: DraftAction): DraftState {
  const rows = state[a.notebookId] ?? []
  const set = (next: DraftRow[]) => ({ ...state, [a.notebookId]: next })
  const patchRow = (key: string, fn: (r: DraftRow) => DraftRow) => set(rows.map((r) => (r.key === key ? fn(r) : r)))

  switch (a.kind) {
    case 'add':
      return set([...rows, newRow(a.row)])
    case 'addMany':
      return set([...rows.filter((r) => !isBlank(r)), ...a.rows.map((r) => newRow(r))])
    case 'update':
      return patchRow(a.key, (r) => ({
        ...r,
        ...a.patch,
        serverError: undefined,
        warning: 'categoryId' in a.patch ? undefined : r.warning, // the warning is about the category
      }))
    case 'touch':
      return patchRow(a.key, (r) => ({ ...r, touched: { ...r.touched, [a.field]: true } }))
    case 'touchAll':
      return set(rows.map((r) => (isBlank(r) ? r : { ...r, touched: Object.fromEntries(FIELDS.map((f) => [f, true])) })))
    case 'remove':
      return set(rows.filter((r) => r.key !== a.key))
    case 'removeMany':
      return set(rows.filter((r) => !a.keys.includes(r.key)))
    case 'rejected': {
      const byKey = new Map(a.errors.map((e) => [e.key, e.message]))
      return set(rows.map((r) => (byKey.has(r.key) ? { ...r, serverError: byKey.get(r.key) } : r)))
    }
    case 'drop': {
      const next = { ...state }
      delete next[a.notebookId]
      return next
    }
  }
}

/** True when the user hasn't typed anything yet (the date is pre-filled, so it doesn't count). */
export function isBlank(r: DraftRow): boolean {
  return !r.type && !r.categoryId && !r.topic.trim() && !r.detail.trim() && !r.amount.trim()
}

// Same limits as bindTransaction in backend/internal/handler/transaction.go.
const MAX_TOPIC = 100
const MAX_DETAIL = 1000

/** Problems per field; an empty object means the row can be saved. */
export function rowIssues(r: DraftRow, categoriesById: Map<string, Category>): Partial<Record<Field, string>> {
  const issues: Partial<Record<Field, string>> = {}
  if (!r.date) issues.date = 'Pick a date'
  if (!r.type) issues.type = 'Pick income or expense'
  const topic = r.topic.trim()
  if (!topic) issues.topic = 'Topic is required'
  else if ([...topic].length > MAX_TOPIC) issues.topic = `At most ${MAX_TOPIC} characters`
  if ([...r.detail.trim()].length > MAX_DETAIL) issues.detail = `At most ${MAX_DETAIL} characters`
  if (parseBaht(r.amount) === null) issues.amount = 'A positive amount, up to 2 decimals'
  if (r.categoryId) {
    const c = categoriesById.get(r.categoryId)
    if (!c) issues.category = 'Category not found'
    else if (r.type && c.type !== r.type) issues.category = `"${c.name}" is an ${c.type} category`
  }
  return issues
}

/**
 * A saved row being edited in the grid: the transaction as loaded, and the same editable
 * shape a draft row has (so the cells and rowIssues are shared). Not part of DraftState.
 */
export interface EditState {
  tx: Transaction
  row: DraftRow
}

export const editKey = (txId: string) => `edit:${txId}`

/** The editable copy of a saved transaction. Every field counts as touched, so a problem shows at once. */
export function fromTransaction(t: Transaction): EditState {
  return {
    tx: t,
    row: {
      key: editKey(t.id),
      date: toDayKey(new Date(t.occurred_at)),
      type: t.type,
      categoryId: t.category_id,
      topic: t.topic,
      detail: t.detail ?? '',
      amount: formatSatang(t.amount),
      touched: Object.fromEntries(FIELDS.map((f) => [f, true])),
    },
  }
}

/**
 * The PUT body for an edited row. Unlike toInput, it keeps the original time of day: the
 * same date sends occurred_at back unchanged, a new date keeps the hour and minute.
 */
export function toUpdateInput(e: EditState): TransactionInput {
  const input = toInput(e.row)
  const at = new Date(e.tx.occurred_at)
  input.occurred_at =
    e.row.date === toDayKey(at) ? e.tx.occurred_at : new Date(`${e.row.date}T${at.toTimeString().slice(0, 8)}`).toISOString()
  return input
}

/** True when the edited row would send exactly what is saved. */
export function isUnchanged(e: EditState): boolean {
  const i = toUpdateInput(e)
  const t = e.tx
  return (
    i.type === t.type &&
    i.category_id === t.category_id &&
    i.topic === t.topic &&
    i.detail === t.detail &&
    i.amount === t.amount &&
    i.occurred_at === t.occurred_at
  )
}

/** Turns a ready row into the request body. Call only when rowIssues(r) is empty. */
export function toInput(r: DraftRow): TransactionInput {
  // The grid only asks for a date; use the current time of day so rows added today
  // sort above the ones already saved today. An imported row keeps the file's time
  // until its date is changed.
  const nowTime = new Date().toTimeString().slice(0, 8)
  const detail = r.detail.trim()
  return {
    category_id: r.categoryId,
    type: r.type as TxType,
    topic: r.topic.trim(),
    detail: detail === '' ? null : detail,
    amount: parseBaht(r.amount)!,
    occurred_at:
      r.occurredAt && toDayKey(new Date(r.occurredAt)) === r.date
        ? new Date(r.occurredAt).toISOString()
        : new Date(`${r.date}T${nowTime}`).toISOString(),
  }
}

/** The draft row for one row of an imported file. Every field counts as touched, so a problem shows at once. */
export function fromImport(it: ImportItem): Partial<DraftRow> {
  return {
    date: toDayKey(new Date(it.occurred_at)),
    occurredAt: it.occurred_at,
    type: it.type,
    categoryId: it.category_id,
    topic: it.topic,
    detail: it.detail ?? '',
    amount: formatSatang(it.amount),
    touched: Object.fromEntries(FIELDS.map((f) => [f, true])),
    source: 'import',
    warning: it.warnings.length ? it.warnings.join('\n') : undefined,
  }
}
