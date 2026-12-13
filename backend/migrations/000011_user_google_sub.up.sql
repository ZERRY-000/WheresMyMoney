-- Sign in with Google: the Google account's "sub" (its permanent id; the email on it can
-- change). NULL = not linked. password_hash is already nullable (000003), so a user who
-- signed up with Google has no password.
ALTER TABLE users ADD COLUMN IF NOT EXISTS google_sub TEXT;
-- one active user per Google account; a deleted user's sub can be used again
CREATE UNIQUE INDEX IF NOT EXISTS users_google_sub_active_key ON users (google_sub)
    WHERE is_delete = FALSE AND google_sub IS NOT NULL;
