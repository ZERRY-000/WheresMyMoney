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
	From       *time.Time // inclusive
	To          *time.Time // exclusive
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
