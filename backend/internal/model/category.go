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

// CategoryColors are the names a category's color can take. The frontend maps each name to
// its hex pair (frontend/src/lib/colors.ts), so the API never stores hex. Keep this list, the
// CHECK in migration 000009_category_color and the keys of colors.ts the same.
var CategoryColors = []string{
	"red", "orange", "yellow", "lime", "green", "teal",
	"cyan", "blue", "indigo", "purple", "pink", "stone",
}

type Category struct {
	ID        uuid.UUID `json:"id"`
	UserID    uuid.UUID `json:"user_id"`
	Name      string    `json:"name"`
	Type      string    `json:"type"`
	Color     string    `json:"color"`
	IsDelete  bool      `json:"is_delete"`
	CreatedAt time.Time `json:"created_at"`
}
