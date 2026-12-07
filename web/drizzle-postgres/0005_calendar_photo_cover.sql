-- A team can choose one representative photo for each calendar date.
ALTER TABLE moadal_private.photos
  ADD COLUMN is_calendar_cover boolean NOT NULL DEFAULT false;

ALTER TABLE moadal_private.photos
  ADD CONSTRAINT photos_cover_date_ck
  CHECK (NOT is_calendar_cover OR calendar_date IS NOT NULL);

CREATE UNIQUE INDEX photos_team_calendar_cover_uq
  ON moadal_private.photos (team_id, calendar_date)
  WHERE is_calendar_cover;
