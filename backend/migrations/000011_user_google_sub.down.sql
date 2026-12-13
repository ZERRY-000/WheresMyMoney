DROP INDEX IF EXISTS users_google_sub_active_key;
ALTER TABLE users DROP COLUMN IF EXISTS google_sub;
