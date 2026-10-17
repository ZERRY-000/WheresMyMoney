CREATE TABLE IF NOT EXISTS notebooks (
    id         UUID        PRIMARY KEY, -- UUID v7, generated in Go
    user_id    INT         NOT NULL REFERENCES users(id),
    name       TEXT        NOT NULL,
    is_delete  BOOLEAN     NOT NULL DEFAULT FALSE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX notebooks_user_id_active_idx ON notebooks (user_id) WHERE is_delete = FALSE;
