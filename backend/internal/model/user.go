package model

import "github.com/google/uuid"

type User struct {
	ID       uuid.UUID `json:"id"`
	Username string    `json:"username"`
	Email    string    `json:"email"`
	IsDelete bool      `json:"is_delete"`

	// PasswordHash is a bcrypt hash; never serialized. Not loaded by the
	// regular read queries, only by those that need it (e.g. login).
	PasswordHash string `json:"-"`
}
