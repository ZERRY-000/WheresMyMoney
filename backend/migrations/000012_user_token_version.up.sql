-- Login tokens carry the user's token_version (claim "ver"); the JWT middleware refuses a
-- token whose version isn't the user's current one. Raising it logs the user out everywhere:
-- a password change does (the device that changed it gets a new token) and so does a Google
-- sign-in that takes the account back from whoever registered with the owner's email.
-- Tokens issued before this column have no "ver", read as 0, so they stay valid.
ALTER TABLE users ADD COLUMN IF NOT EXISTS token_version INTEGER NOT NULL DEFAULT 0;
