package repository

import (
	"context"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"
)

// LoginThrottleRepository counts login attempts per email (table login_throttle). Times come
// from the database's now(), so every Lambda instance agrees on them.
type LoginThrottleRepository struct {
	db *pgxpool.Pool
}

func NewLoginThrottleRepository(db *pgxpool.Pool) *LoginThrottleRepository {
	return &LoginThrottleRepository{db: db}
}

// Attempt counts one login attempt for email and returns the attempts in the current window
// and how long until that window ends. A window starts at the first attempt and lasts window;
// an attempt after it starts a new one at 1. It's one statement, so attempts sent at the
// same moment can't slip past the count.
func (r *LoginThrottleRepository) Attempt(ctx context.Context, email string, window time.Duration) (int, time.Duration, error) {
	var count, secondsLeft int
	err := r.db.QueryRow(ctx, `
		INSERT INTO login_throttle AS t (email, failed_count, window_start)
		VALUES ($1, 1, now())
		ON CONFLICT (email) DO UPDATE SET
			failed_count = CASE WHEN t.window_start <= now() - make_interval(secs => $2) THEN 1 ELSE t.failed_count + 1 END,
			window_start = CASE WHEN t.window_start <= now() - make_interval(secs => $2) THEN now() ELSE t.window_start END
		RETURNING failed_count,
			GREATEST(CEIL(EXTRACT(EPOCH FROM t.window_start + make_interval(secs => $2) - now())), 0)::int`,
		email, window.Seconds(),
	).Scan(&count, &secondsLeft)
	if err != nil {
		return 0, 0, err
	}
	if count == 1 {
		// a new window: a good moment to drop rows whose window ended long ago, so emails
		// tried once (often ones with no account) don't pile up
		if _, err := r.db.Exec(ctx, `DELETE FROM login_throttle WHERE window_start < now() - interval '1 day'`); err != nil {
			return 0, 0, err
		}
	}
	return count, time.Duration(secondsLeft) * time.Second, nil
}

// Clear forgets email's attempts (after a successful login).
func (r *LoginThrottleRepository) Clear(ctx context.Context, email string) error {
	_, err := r.db.Exec(ctx, `DELETE FROM login_throttle WHERE email = $1`, email)
	return err
}
