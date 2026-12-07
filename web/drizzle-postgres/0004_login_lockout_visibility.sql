-- Keep login keys opaque; link only known accounts for administrator visibility.
ALTER TABLE moadal_private.login_attempts
  ADD COLUMN scope text NOT NULL DEFAULT 'legacy',
  ADD COLUMN account_user_id text REFERENCES moadal_private.users(id) ON DELETE SET NULL;

CREATE INDEX login_attempts_blocked_until_idx
  ON moadal_private.login_attempts (blocked_until);
