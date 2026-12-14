-- Photo objects whose database rows are already gone. Rows are queued in the same
-- transaction that removes the photos, so a failed or interrupted Storage call
-- can be retried by the scheduled cleanup instead of leaving an orphaned file.
CREATE TABLE moadal_private.storage_deletions (
  path text PRIMARY KEY,
  created_at bigint NOT NULL,
  attempts integer NOT NULL DEFAULT 0,
  next_attempt_at bigint NOT NULL
);

CREATE INDEX storage_deletions_next_attempt_idx
  ON moadal_private.storage_deletions (next_attempt_at);

-- Same access model as every other table: browser roles denied, server role allowed.
REVOKE ALL ON moadal_private.storage_deletions FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON moadal_private.storage_deletions TO moadal_app;
ALTER TABLE moadal_private.storage_deletions ENABLE ROW LEVEL SECURITY;
CREATE POLICY moadal_app_server ON moadal_private.storage_deletions
  FOR ALL TO moadal_app USING (true) WITH CHECK (true);
