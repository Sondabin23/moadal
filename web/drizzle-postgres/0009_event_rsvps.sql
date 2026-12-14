-- Attendance answers for meetings and trips. One answer per member per occurrence:
-- occurrence_at is 0 for a one-off event and the occurrence start (UTC ms) for a
-- repeating one.
CREATE TABLE moadal_private.event_rsvps (
  event_id text NOT NULL REFERENCES moadal_private.calendar_events(id) ON DELETE CASCADE,
  occurrence_at bigint NOT NULL DEFAULT 0,
  user_id text NOT NULL REFERENCES moadal_private.users(id) ON DELETE CASCADE,
  team_id text NOT NULL REFERENCES moadal_private.teams(id) ON DELETE CASCADE,
  status text NOT NULL,
  updated_at bigint NOT NULL,
  PRIMARY KEY (event_id, occurrence_at, user_id),
  CONSTRAINT event_rsvps_status_ck CHECK (status IN ('yes', 'no', 'maybe'))
);

CREATE INDEX event_rsvps_team_user_idx ON moadal_private.event_rsvps (team_id, user_id);

REVOKE ALL ON moadal_private.event_rsvps FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON moadal_private.event_rsvps TO moadal_app;
ALTER TABLE moadal_private.event_rsvps ENABLE ROW LEVEL SECURITY;
CREATE POLICY moadal_app_server ON moadal_private.event_rsvps
  FOR ALL TO moadal_app USING (true) WITH CHECK (true);
