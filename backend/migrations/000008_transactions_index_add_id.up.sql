-- lists are ordered by occurred_at DESC, id DESC and paged with (occurred_at, id) < (cursor),
-- so the index carries id too
DROP INDEX IF EXISTS transactions_notebook_occurred_active_idx;
CREATE INDEX transactions_notebook_occurred_id_active_idx ON transactions (notebook_id, occurred_at DESC, id DESC) WHERE is_delete = FALSE;
