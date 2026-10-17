DROP INDEX users_email_active_key;
ALTER TABLE users ADD CONSTRAINT users_email_key UNIQUE (email);
