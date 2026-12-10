-- Failed logins per email, to slow down guessing one account's password from many IPs.
-- Unlike the other tables: no UUID id, no is_delete and no FK to users. A row is a short-lived
-- counter that is really deleted (on a successful login, or a day after its window), and it
-- also counts emails with no account, so a 429 doesn't tell which emails are registered.
CREATE TABLE IF NOT EXISTS login_throttle (
    email        TEXT PRIMARY KEY,                             -- lowercased, like users.email
    failed_count INT NOT NULL CHECK (failed_count > 0),        -- attempts in the current window
    window_start TIMESTAMPTZ NOT NULL                          -- first attempt of the window
);
-- finds the stale rows to delete
CREATE INDEX IF NOT EXISTS login_throttle_window_start_idx ON login_throttle (window_start);
