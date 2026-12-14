-- Account recovery codes, a per-user default team, photo reactions and comment
-- notifications.

-- One-time recovery codes. Only a SHA-256 digest of "<user id>:<code>" is stored;
-- the 60-bit codes are shown once and cannot be recovered from the database.
CREATE TABLE moadal_private.recovery_codes (
  id text PRIMARY KEY,
  user_id text NOT NULL REFERENCES moadal_private.users(id) ON DELETE CASCADE,
  code_hash text NOT NULL,
  used_at bigint,
  created_at bigint NOT NULL
);
CREATE UNIQUE INDEX recovery_codes_hash_uq ON moadal_private.recovery_codes (code_hash);
CREATE INDEX recovery_codes_user_idx ON moadal_private.recovery_codes (user_id);

-- Set when an administrator issues a temporary password; cleared by a password change.
ALTER TABLE moadal_private.users
  ADD COLUMN password_change_required boolean NOT NULL DEFAULT false;

-- The default team lives on the membership row, so leaving or being removed from a
-- team clears it automatically. At most one default per user.
ALTER TABLE moadal_private.team_members
  ADD COLUMN is_default boolean NOT NULL DEFAULT false;
CREATE UNIQUE INDEX team_members_user_default_uq
  ON moadal_private.team_members (user_id) WHERE is_default;

-- One reaction per member per photo; the member can change or remove it.
CREATE TABLE moadal_private.photo_reactions (
  photo_id text NOT NULL REFERENCES moadal_private.photos(id) ON DELETE CASCADE,
  user_id text NOT NULL REFERENCES moadal_private.users(id) ON DELETE CASCADE,
  team_id text NOT NULL REFERENCES moadal_private.teams(id) ON DELETE CASCADE,
  kind text NOT NULL,
  created_at bigint NOT NULL,
  PRIMARY KEY (photo_id, user_id),
  CONSTRAINT photo_reactions_kind_ck CHECK (kind IN ('heart', 'like', 'laugh', 'wow', 'touched'))
);
CREATE INDEX photo_reactions_team_idx ON moadal_private.photo_reactions (team_id);
CREATE INDEX photo_reactions_user_idx ON moadal_private.photo_reactions (user_id);

-- Comment notifications point at a photo instead of an event.
ALTER TABLE moadal_private.notifications ALTER COLUMN event_id DROP NOT NULL;
ALTER TABLE moadal_private.notifications
  ADD COLUMN photo_id text REFERENCES moadal_private.photos(id) ON DELETE CASCADE;
CREATE INDEX notifications_photo_idx ON moadal_private.notifications (photo_id)
  WHERE photo_id IS NOT NULL;

REVOKE ALL ON moadal_private.recovery_codes FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON moadal_private.recovery_codes TO moadal_app;
ALTER TABLE moadal_private.recovery_codes ENABLE ROW LEVEL SECURITY;
CREATE POLICY moadal_app_server ON moadal_private.recovery_codes
  FOR ALL TO moadal_app USING (true) WITH CHECK (true);

REVOKE ALL ON moadal_private.photo_reactions FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON moadal_private.photo_reactions TO moadal_app;
ALTER TABLE moadal_private.photo_reactions ENABLE ROW LEVEL SECURITY;
CREATE POLICY moadal_app_server ON moadal_private.photo_reactions
  FOR ALL TO moadal_app USING (true) WITH CHECK (true);
