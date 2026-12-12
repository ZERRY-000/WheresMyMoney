package model

import (
	"time"

	"github.com/google/uuid"
)

// Values of the source column.
const (
	SourceManual = "manual"
	SourceImport = "import"
)

type Transaction struct {
	ID         uuid.UUID  `json:"id"`
	NotebookID uuid.UUID  `json:"notebook_id"`
	CategoryID *uuid.UUID `json:"category_id"`
	Type       string     `json:"type"`
	Topic      string     `json:"topic"`
	Detail     *string    `json:"detail"`
	Amount     int64      `json:"amount"` // satang
	OccurredAt time.Time  `json:"occurred_at"`
	Source     string     `json:"source"`
	IsDelete   bool       `json:"is_delete"`
	CreatedAt  time.Time  `json:"created_at"`
	UpdatedAt  time.Time  `json:"updated_at"`
}

// TransactionFilter selects transactions for a list page. Zero values mean "no filter".
type TransactionFilter struct {
	NotebookIDs []uuid.UUID // empty: all of the user's notebooks
	Type        string
	CategoryIDs []uuid.UUID // empty: any category; otherwise uncategorized rows drop out
	From        *time.Time  // inclusive
	To          *time.Time  // exclusive
	After       *TransactionCursor
	Limit       int
}

// TransactionCursor is the position of the last row of a page. Lists are ordered by
// occurred_at DESC, id DESC, so the next page starts right after (OccurredAt, ID).
type TransactionCursor struct {
	OccurredAt time.Time
	ID         uuid.UUID
}

// TransactionSummary is the total of the transactions matching a filter, in satang.
type TransactionSummary struct {
	Income  int64 `json:"income"`
	Expense int64 `json:"expense"`
	Balance int64 `json:"balance"` // Income - Expense; negative when spending more than earned
	Count   int   `json:"count"`
}

// CategoryTotal is the total of one category's transactions of one type, in satang. A
// category has one type, so it gets one row; uncategorized transactions (CategoryID nil)
// get a row per type. Name and Color come from the category even when it is deleted, since
// its transactions still point to it.
type CategoryTotal struct {
	CategoryID *uuid.UUID `json:"category_id"` // nil: no category
	Name       *string    `json:"name"`
	Color      *string    `json:"color"`
	Type       string     `json:"type"`
	Amount     int64      `json:"amount"`
	Count      int        `json:"count"`
}

// Units a PeriodTotal can cover.
const (
	PeriodDay   = "day"
	PeriodMonth = "month"
)

// PeriodTotal is the income and expense of one day or month (in Thai time), in satang.
type PeriodTotal struct {
	Period  string `json:"period"` // first day of the period, YYYY-MM-DD
	Income  int64  `json:"income"`
	Expense int64  `json:"expense"`
	Count   int    `json:"count"`
}

// TransactionExportRow is a transaction with its notebook and category names, for export.
type TransactionExportRow struct {
	Transaction
	NotebookName string
	CategoryName *string // nil when the transaction has no category
}

// TransactionInput is the part of a transaction the user sets on create and update.
type TransactionInput struct {
	CategoryID *uuid.UUID
	Type       string
	Topic      string
	Detail     *string
	Amount     int64 // satang
	OccurredAt time.Time
}

// TransactionCreate is one new transaction of a TransactionChanges, in its notebook.
type TransactionCreate struct {
	NotebookID uuid.UUID
	Input      TransactionInput
	Source     string // SourceManual or SourceImport
}

// TransactionUpdate replaces every user-set field of an existing transaction.
type TransactionUpdate struct {
	ID    uuid.UUID
	Input TransactionInput
}

// TransactionChanges is what POST /transactions/changes saves in one DB transaction:
// new rows (in any of the user's notebooks), edited rows and deleted rows.
type TransactionChanges struct {
	Create []TransactionCreate
	Update []TransactionUpdate
	Delete []uuid.UUID
}

// TransactionChangesResult is the saved rows, each list in the order it was sent.
type TransactionChangesResult struct {
	Created []Transaction `json:"created"`
	Updated []Transaction `json:"updated"`
	Deleted []uuid.UUID   `json:"deleted"`
}
