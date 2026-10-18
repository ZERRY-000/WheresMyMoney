-- back to SERIAL; existing users are renumbered from 1
ALTER TABLE users ADD COLUMN old_id SERIAL;
ALTER TABLE notebooks ADD COLUMN old_user_id INT;
UPDATE notebooks n SET old_user_id = u.old_id FROM users u WHERE u.id = n.user_id;

ALTER TABLE notebooks DROP CONSTRAINT notebooks_user_id_fkey;
ALTER TABLE notebooks DROP COLUMN user_id;
ALTER TABLE notebooks RENAME COLUMN old_user_id TO user_id;
ALTER TABLE notebooks ALTER COLUMN user_id SET NOT NULL;

ALTER TABLE users DROP COLUMN id;
ALTER TABLE users RENAME COLUMN old_id TO id;
ALTER TABLE users ADD PRIMARY KEY (id);

ALTER TABLE notebooks ADD CONSTRAINT notebooks_user_id_fkey FOREIGN KEY (user_id) REFERENCES users(id);
CREATE INDEX notebooks_user_id_active_idx ON notebooks (user_id) WHERE is_delete = FALSE;
