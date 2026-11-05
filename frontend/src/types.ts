// Shapes of the Go API's JSON (backend/internal/model). Keep field names identical so
// src/api can switch from mock data to fetch() without touching any component.

export type TxType = 'income' | 'expense'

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
  // Not in the backend yet: planned migration 000009_category_colors.
  main_color: string
  highlight_color: string
  is_delete: boolean
  created_at: string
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
  source: 'manual' | 'import'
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

export interface TransactionPage {
  items: Transaction[]
  next_cursor: string | null // null on the last page
}
