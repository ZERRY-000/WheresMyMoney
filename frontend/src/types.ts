// Shapes of the Go API's JSON (backend/internal/model). Keep field names identical:
// src/api returns the parsed JSON as these types without mapping it.
import type { CategoryColor } from '@/lib/colors'

export type TxType = 'income' | 'expense'

// Where a transaction came from: typed in the app, or read from a file (Import).
export type TxSource = 'manual' | 'import'

// GET /users/me, POST /auth/register (model.User; the password hash is never sent).
export interface User {
  id: string
  username: string
  email: string
  is_delete: boolean
  has_password: boolean // false: signed up with Google and never set one
  google_linked: boolean // a Google account can log in to this user
}

export interface Notebook {
  id: string
  user_id: string
  name: string
  is_delete: boolean
  created_at: string
  updated_at: string
}

export interface Category {
  id: string
  user_id: string
  name: string
  type: TxType
  color: CategoryColor // a palette key; lib/colors.ts maps it to the chip's hex pair
  is_delete: boolean
  created_at: string
}

// Body of POST /categories (handler/category.go categoryRequest).
export interface CategoryInput {
  name: string
  type: TxType
  color: CategoryColor
}

export interface Transaction {
  id: string
  notebook_id: string
  category_id: string | null
  type: TxType
  topic: string
  detail: string | null
  amount: number // satang, always an integer
  occurred_at: string // RFC 3339
  source: TxSource
  is_delete: boolean
  created_at: string
  updated_at: string
}

// Body of one transaction on create (handler/transaction.go transactionRequest).
export interface TransactionInput {
  category_id: string | null
  type: TxType
  topic: string
  detail: string | null
  amount: number // satang
  occurred_at: string
}

// Body of POST /transactions/changes (handler/transaction.go changesRequest). Each list
// may be empty; 1 to 500 items in all. A create without source is saved as 'manual'.
export interface ChangesInput {
  create: (TransactionInput & { notebook_id: string; source?: TxSource })[]
  update: (TransactionInput & { id: string })[]
  delete: string[] // transaction ids
}

// One readable row of an imported file (handler/transaction_import.go importItem): a
// transaction body, its row number in the file (the header is row 1) and what to check.
export interface ImportItem extends TransactionInput {
  row: number
  category_name: string // as written in the file, '' if none; category_id is null when it matched none
  warnings: string[] // e.g. a category name that matched none, so category_id is null
}

// 200 of POST /notebooks/:id/transactions/import. Every non-blank row of the file is in
// one of the two lists, in file order.
export interface ImportResult {
  items: ImportItem[]
  errors: { row: number; message: string }[]
}

// 200 of POST /transactions/changes (model.TransactionChangesResult), in the order sent.
export interface ChangesResult {
  created: Transaction[]
  updated: Transaction[]
  deleted: string[]
}

export interface TransactionPage {
  items: Transaction[]
  next_cursor: string | null // null on the last page
}

// Query filters of GET /transactions and GET /transactions/summary. An empty or missing
// list means "all"; from is inclusive and to exclusive, both RFC 3339.
export interface TransactionFilter {
  notebookIds?: string[]
  categoryIds?: string[]
  from?: string
  to?: string
}

// GET /transactions/summary (model.TransactionSummary). Amounts in satang.
export interface TransactionSummary {
  income: number
  expense: number
  balance: number // income - expense; negative when spending more than earned
  count: number
}

// GET /transactions/summary/categories (model.CategoryTotal): one row per category and
// type, largest first. category_id, name and color are null for uncategorized rows; a
// deleted category keeps its name and color.
export interface CategoryTotal {
  category_id: string | null
  name: string | null
  color: CategoryColor | null
  type: TxType
  amount: number // satang
  count: number
}

export type PeriodUnit = 'day' | 'month'

// GET /transactions/summary/periods (model.PeriodTotal): days or months with at least one
// transaction, oldest first, cut in Thai time.
export interface PeriodTotal {
  period: string // first day of the period, YYYY-MM-DD
  income: number
  expense: number
  count: number
}
