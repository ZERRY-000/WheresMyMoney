DROP INDEX IF EXISTS transactions_notebook_occurred_id_active_idx;
CREATE INDEX transactions_notebook_occurred_active_idx ON transactions (notebook_id, occurred_at DESC) WHERE is_delete = FALSE;
