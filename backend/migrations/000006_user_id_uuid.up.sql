-- users.id and notebooks.user_id: INT -> UUID. New users get a UUID v7 from Go;
-- existing rows get a random v4 here (Postgres 17 has no uuidv7()).
ALTER TABLE users ADD COLUMN new_id UUID NOT NULL DEFAULT gen_random_uuid();
ALTER TABLE notebooks ADD COLUMN new_user_id UUID;
UPDATE notebooks n SET new_user_id = u.new_id FROM users u WHERE u.id = n.user_id;

ALTER TABLE notebooks DROP CONSTRAINT notebooks_user_id_fkey;
ALTER TABLE notebooks DROP COLUMN user_id; -- also drops notebooks_user_id_active_idx
ALTER TABLE notebooks RENAME COLUMN new_user_id TO user_id;
ALTER TABLE notebooks ALTER COLUMN user_id SET NOT NULL;

ALTER TABLE users DROP COLUMN id; -- also drops users_pkey and the serial sequence
ALTER TABLE users RENAME COLUMN new_id TO id;
ALTER TABLE users ALTER COLUMN id DROP DEFAULT;
ALTER TABLE users ADD PRIMARY KEY (id);

ALTER TABLE notebooks ADD CONSTRAINT notebooks_user_id_fkey FOREIGN KEY (user_id) REFERENCES users(id);
CREATE INDEX notebooks_user_id_active_idx ON notebooks (user_id) WHERE is_delete = FALSE;
