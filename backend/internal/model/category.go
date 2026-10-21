package model

import (
	"time"

	"github.com/google/uuid"
)

// Values of the type column, shared by categories and transactions.
const (
	TypeIncome  = "income"
	TypeExpense = "expense"
)

type Category struct {
	ID        uuid.UUID `json:"id"`
	UserID    uuid.UUID `json:"user_id"`
	Name      string    `json:"name"`
	Type      string    `json:"type"`
	IsDelete  bool      `json:"is_delete"`
	CreatedAt time.Time `json:"created_at"`
}
