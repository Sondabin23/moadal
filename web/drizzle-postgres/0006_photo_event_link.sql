-- A photo can belong to one team event, so a trip or meeting shows its own photos.
-- Deleting the event keeps the photo and only clears the link.
ALTER TABLE moadal_private.photos
  ADD COLUMN event_id text;

ALTER TABLE moadal_private.photos
  ADD CONSTRAINT photos_event_id_calendar_events_id_fk
  FOREIGN KEY (event_id) REFERENCES moadal_private.calendar_events(id)
  ON DELETE SET NULL ON UPDATE NO ACTION;

CREATE INDEX photos_team_event_idx
  ON moadal_private.photos (team_id, event_id)
  WHERE event_id IS NOT NULL;
