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
	// ErrGoogleSubTaken means another active user is already linked to that Google account.
	ErrGoogleSubTaken = errors.New("google account already linked to another user")
)

// googleSubActiveKey is the unique index on users.google_sub (000011); a unique_violation on
// it means the Google account, any other on users means the email.
const googleSubActiveKey = "users_google_sub_active_key"

// userColumns is what every query that returns a model.User selects, in scanUser's order.
// has_password and google_linked are worked out in SQL, so the hash and the sub stay in the DB.
const userColumns = `id, username, email, is_delete,
	(password_hash IS NOT NULL AND password_hash <> ''), (google_sub IS NOT NULL), token_version`

// scanUser reads userColumns into u, then any extra destinations after them.
func scanUser(row pgx.Row, u *model.User, extra ...any) error {
	dest := []any{&u.ID, &u.Username, &u.Email, &u.IsDelete, &u.HasPassword, &u.GoogleLinked, &u.TokenVersion}
	return row.Scan(append(dest, extra...)...)
}

// uniqueErr maps a unique_violation on users to ErrEmailTaken or ErrGoogleSubTaken; any other
// error is returned as is.
func uniqueErr(err error) error {
	var pgErr *pgconn.PgError
	if !errors.As(err, &pgErr) || pgErr.Code != "23505" { // unique_violation
		return err
	}
	if pgErr.ConstraintName == googleSubActiveKey {
		return ErrGoogleSubTaken
	}
	return ErrEmailTaken
}

type UserRepository struct {
	db *pgxpool.Pool
}

func NewUserRepository(db *pgxpool.Pool) *UserRepository {
	repo := UserRepository{db: db} // create struct UserRepository(db: db [params])
	return &repo                   // return repo variable pointer
}

func (r *UserRepository) GetByID(ctx context.Context, id uuid.UUID) (model.User, error) {
	var u model.User
	err := scanUser(r.db.QueryRow(ctx,
		`SELECT `+userColumns+` FROM users WHERE id = $1 AND is_delete = FALSE`, id,
	), &u)
	if errors.Is(err, pgx.ErrNoRows) {
		return model.User{}, ErrUserNotFound
	}
	return u, err
}

// TokenVersion returns an active user's token_version; active is false if the user doesn't
// exist or is deleted. The JWT middleware calls it on every request, so a deleted user's
// token, or one issued before the version was raised, stops working at once.
func (r *UserRepository) TokenVersion(ctx context.Context, id uuid.UUID) (version int, active bool, err error) {
	err = r.db.QueryRow(ctx,
		`SELECT token_version FROM users WHERE id = $1 AND is_delete = FALSE`, id,
	).Scan(&version)
	if errors.Is(err, pgx.ErrNoRows) {
		return 0, false, nil
	}
	return version, err == nil, err
}

// GetByEmail also loads PasswordHash, for login. A user with no password (signed up with
// Google) gets "", which no password matches.
func (r *UserRepository) GetByEmail(ctx context.Context, email string) (model.User, error) {
	var u model.User
	err := scanUser(r.db.QueryRow(ctx,
		`SELECT `+userColumns+`, COALESCE(password_hash, '') FROM users WHERE email = $1 AND is_delete = FALSE`, email,
	), &u, &u.PasswordHash)
	if errors.Is(err, pgx.ErrNoRows) {
		return model.User{}, ErrUserNotFound
	}
	return u, err
}

// GetByGoogleSub finds the active user linked to a Google account.
func (r *UserRepository) GetByGoogleSub(ctx context.Context, sub string) (model.User, error) {
	var u model.User
	err := scanUser(r.db.QueryRow(ctx,
		`SELECT `+userColumns+` FROM users WHERE google_sub = $1 AND is_delete = FALSE`, sub,
	), &u)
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

// SetPassword replaces an active user's bcrypt hash and raises token_version, so every token
// issued before stops working; it returns the user with the new version, to sign a token for
// the device that made the change. users has no updated_at column.
func (r *UserRepository) SetPassword(ctx context.Context, id uuid.UUID, passwordHash string) (model.User, error) {
	var u model.User
	err := scanUser(r.db.QueryRow(ctx,
		`UPDATE users SET password_hash = $1, token_version = token_version + 1
		WHERE id = $2 AND is_delete = FALSE RETURNING `+userColumns,
		passwordHash, id,
	), &u)
	if errors.Is(err, pgx.ErrNoRows) { // no such user, or deleted meanwhile
		return model.User{}, ErrUserNotFound
	}
	return u, err
}

// SetGoogleSub links an active user to a Google account, replacing any account linked
// before. ErrGoogleSubTaken if another active user is linked to sub.
func (r *UserRepository) SetGoogleSub(ctx context.Context, id uuid.UUID, sub string) error {
	tag, err := r.db.Exec(ctx,
		`UPDATE users SET google_sub = $1 WHERE id = $2 AND is_delete = FALSE`, sub, id,
	)
	if err != nil {
		return uniqueErr(err)
	}
	if tag.RowsAffected() == 0 { // no such user, or deleted meanwhile
		return ErrUserNotFound
	}
	return nil
}

// ReclaimForGoogle hands an active user to the Google account that owns its email: links it
// to sub (replacing any other Google account), removes the password and raises token_version,
// in one statement. Whoever registered with the email before can't log in any more, by
// password or by a token. ErrGoogleSubTaken if another active user is linked to sub.
func (r *UserRepository) ReclaimForGoogle(ctx context.Context, id uuid.UUID, sub string) (model.User, error) {
	var u model.User
	err := scanUser(r.db.QueryRow(ctx,
		`UPDATE users SET google_sub = $1, password_hash = NULL, token_version = token_version + 1
		WHERE id = $2 AND is_delete = FALSE RETURNING `+userColumns,
		sub, id,
	), &u)
	if errors.Is(err, pgx.ErrNoRows) { // deleted meanwhile
		return model.User{}, ErrUserNotFound
	}
	if err != nil {
		return model.User{}, uniqueErr(err)
	}
	return u, nil
}

func (r *UserRepository) Create(ctx context.Context, username, email, passwordHash string) (model.User, error) {
	id, err := uuid.NewV7()
	if err != nil {
		return model.User{}, err
	}
	var u model.User
	err = scanUser(r.db.QueryRow(ctx,
		`INSERT INTO users (id, username, email, password_hash) VALUES ($1, $2, $3, $4) RETURNING `+userColumns,
		id, username, email, passwordHash,
	), &u)
	if err != nil {
		return model.User{}, uniqueErr(err)
	}
	return u, nil
}

// CreateGoogle adds a user who signed up with Google: linked to sub, with no password.
// ErrEmailTaken if an active user has the email, ErrGoogleSubTaken if one is linked to sub.
func (r *UserRepository) CreateGoogle(ctx context.Context, username, email, sub string) (model.User, error) {
	id, err := uuid.NewV7()
	if err != nil {
		return model.User{}, err
	}
	var u model.User
	err = scanUser(r.db.QueryRow(ctx,
		`INSERT INTO users (id, username, email, google_sub) VALUES ($1, $2, $3, $4) RETURNING `+userColumns,
		id, username, email, sub,
	), &u)
	if err != nil {
		return model.User{}, uniqueErr(err)
	}
	return u, nil
}

func (r *UserRepository) Update(ctx context.Context, id uuid.UUID, username, email *string) (model.User, error) {
	var u model.User
	// a nil pointer is sent as NULL, so COALESCE keeps the current value
	err := scanUser(r.db.QueryRow(ctx,
		`UPDATE users SET username = COALESCE($1::text, username), email = COALESCE($2::text, email) WHERE id = $3 AND is_delete = FALSE RETURNING `+userColumns,
		username, email, id,
	), &u)
	if errors.Is(err, pgx.ErrNoRows) { // no row matched the id
		return model.User{}, ErrUserNotFound
	}
	if err != nil {
		return model.User{}, uniqueErr(err)
	}
	return u, nil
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
