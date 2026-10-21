CREATE TABLE IF NOT EXISTS categories (
    id         UUID        PRIMARY KEY, -- UUID v7, generated in Go
    user_id    UUID        NOT NULL REFERENCES users(id),
    name       TEXT        NOT NULL,
    type       TEXT        NOT NULL CHECK (type IN ('income', 'expense')),
    is_delete  BOOLEAN     NOT NULL DEFAULT FALSE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
-- a user can't have two active categories with the same name and type
CREATE UNIQUE INDEX categories_user_type_name_active_key ON categories (user_id, type, name) WHERE is_delete = FALSE;

CREATE TABLE IF NOT EXISTS transactions (
    id          UUID        PRIMARY KEY, -- UUID v7, generated in Go
    notebook_id UUID        NOT NULL REFERENCES notebooks(id),
    category_id UUID        REFERENCES categories(id),
    type        TEXT        NOT NULL CHECK (type IN ('income', 'expense')),
    topic       TEXT        NOT NULL,
    detail      TEXT,
    amount      BIGINT      NOT NULL CHECK (amount > 0), -- satang
    occurred_at TIMESTAMPTZ NOT NULL,
    source      TEXT        NOT NULL DEFAULT 'manual' CHECK (source IN ('manual', 'import')),
    is_delete   BOOLEAN     NOT NULL DEFAULT FALSE,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
-- listing a notebook's (or several notebooks') transactions, newest first
CREATE INDEX transactions_notebook_occurred_active_idx ON transactions (notebook_id, occurred_at DESC) WHERE is_delete = FALSE;
