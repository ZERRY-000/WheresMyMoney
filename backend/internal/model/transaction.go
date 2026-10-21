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

// TransactionInput is the part of a transaction the user sets on create and update.
type TransactionInput struct {
	CategoryID *uuid.UUID
	Type       string
	Topic      string
	Detail     *string
	Amount     int64 // satang
	OccurredAt time.Time
}
