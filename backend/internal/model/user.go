package model

import "github.com/google/uuid"

type User struct {
	ID       uuid.UUID `json:"id"`
	Username string    `json:"username"`
	Email    string    `json:"email"`
	IsDelete bool      `json:"is_delete"`

	// HasPassword is false for a user who signed up with Google and never set a password,
	// so the frontend hides the change-password form.
	HasPassword bool `json:"has_password"`
	// GoogleLinked is true when a Google account can log in to this user.
	GoogleLinked bool `json:"google_linked"`

	// TokenVersion goes into every login token (claim "ver"); the JWT middleware refuses
	// tokens with an older one, so raising it logs the user out everywhere. Never serialized.
	TokenVersion int `json:"-"`

	// PasswordHash is a bcrypt hash; never serialized. Not loaded by the
	// regular read queries, only by those that need it (e.g. login).
	PasswordHash string `json:"-"`
}
