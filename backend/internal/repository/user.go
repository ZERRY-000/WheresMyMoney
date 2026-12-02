package repository

import (
	"context"
	"errors"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
	"github.com/jackc/pgx/v5/pgxpool"

	"wheresmymoney/internal/model"
)

var (
	ErrUserNotFound = errors.New("user not found")
	ErrEmailTaken   = errors.New("email already taken")
)

type UserRepository struct {
	db *pgxpool.Pool
}

func NewUserRepository(db *pgxpool.Pool) *UserRepository {
	repo := UserRepository{db: db} // create struct UserRepository(db: db [params])
	return &repo                   // return repo variable pointer
}

func (r *UserRepository) GetByID(ctx context.Context, id uuid.UUID) (model.User, error) {
	var u model.User
	err := r.db.QueryRow(ctx,
		`SELECT id, username, email, is_delete FROM users WHERE id = $1 AND is_delete = FALSE`, id,
	).Scan(&u.ID, &u.Username, &u.Email, &u.IsDelete)
	if errors.Is(err, pgx.ErrNoRows) {
		return model.User{}, ErrUserNotFound
	}
	return u, err
}

// IsActive reports whether the user exists and isn't deleted; the JWT middleware calls it
// on every request, so a deleted user's token stops working at once.
func (r *UserRepository) IsActive(ctx context.Context, id uuid.UUID) (bool, error) {
	var active bool
	err := r.db.QueryRow(ctx,
		`SELECT EXISTS (SELECT 1 FROM users WHERE id = $1 AND is_delete = FALSE)`, id,
	).Scan(&active)
	return active, err
}

// GetByEmail also loads PasswordHash, for login.
func (r *UserRepository) GetByEmail(ctx context.Context, email string) (model.User, error) {
	var u model.User
	err := r.db.QueryRow(ctx,
		`SELECT id, username, email, is_delete, password_hash FROM users WHERE email = $1 AND is_delete = FALSE`, email,
	).Scan(&u.ID, &u.Username, &u.Email, &u.IsDelete, &u.PasswordHash)
	if errors.Is(err, pgx.ErrNoRows) {
		return model.User{}, ErrUserNotFound
	}
	return u, err
}

// PasswordHash loads only the bcrypt hash of an active user, for changing the password.
// The column is nullable (000003), so a NULL comes back as "", which no password matches.
func (r *UserRepository) PasswordHash(ctx context.Context, id uuid.UUID) (string, error) {
	var hash string
	err := r.db.QueryRow(ctx,
		`SELECT COALESCE(password_hash, '') FROM users WHERE id = $1 AND is_delete = FALSE`, id,
	).Scan(&hash)
	if errors.Is(err, pgx.ErrNoRows) {
		return "", ErrUserNotFound
	}
	return hash, err
}

// SetPassword replaces an active user's bcrypt hash. users has no updated_at column, so
// only the hash changes.
func (r *UserRepository) SetPassword(ctx context.Context, id uuid.UUID, passwordHash string) error {
	tag, err := r.db.Exec(ctx,
		`UPDATE users SET password_hash = $1 WHERE id = $2 AND is_delete = FALSE`, passwordHash, id,
	)
	if err != nil {
		return err
	}
	if tag.RowsAffected() == 0 { // no such user, or deleted meanwhile
		return ErrUserNotFound
	}
	return nil
}

func (r *UserRepository) Create(ctx context.Context, username, email, passwordHash string) (model.User, error) {
	id, err := uuid.NewV7()
	if err != nil {
		return model.User{}, err
	}
	var u model.User
	err = r.db.QueryRow(ctx,
		`INSERT INTO users (id, username, email, password_hash) VALUES ($1, $2, $3, $4) RETURNING id, username, email, is_delete`,
		id, username, email, passwordHash,
	).Scan(&u.ID, &u.Username, &u.Email, &u.IsDelete)
	var pgErr *pgconn.PgError
	if errors.As(err, &pgErr) && pgErr.Code == "23505" { // unique_violation
		return model.User{}, ErrEmailTaken
	}
	return u, err
}

func (r *UserRepository) Update(ctx context.Context, id uuid.UUID, username, email *string) (model.User, error) {
	var u model.User
	// a nil pointer is sent as NULL, so COALESCE keeps the current value
	err := r.db.QueryRow(ctx,
		`UPDATE users SET username = COALESCE($1::text, username), email = COALESCE($2::text, email) WHERE id = $3 AND is_delete = FALSE RETURNING id, username, email, is_delete`,
		username, email, id,
	).Scan(&u.ID, &u.Username, &u.Email, &u.IsDelete)
	if errors.Is(err, pgx.ErrNoRows) { // no row matched the id
		return model.User{}, ErrUserNotFound
	}
	var pgErr *pgconn.PgError
	if errors.As(err, &pgErr) && pgErr.Code == "23505" { // unique_violation
		return model.User{}, ErrEmailTaken
	}
	return u, err
}

// Delete soft-deletes a user by setting is_delete = TRUE.
func (r *UserRepository) Delete(ctx context.Context, id uuid.UUID) error {
	tag, err := r.db.Exec(ctx,
		`UPDATE users SET is_delete = TRUE WHERE id = $1 AND is_delete = FALSE`, id,
	)
	if err != nil {
		return err
	}
	if tag.RowsAffected() == 0 { // no such user, or already deleted
		return ErrUserNotFound
	}
	return nil
}
