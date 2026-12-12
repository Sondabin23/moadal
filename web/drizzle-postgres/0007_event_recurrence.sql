-- Repeating events (weekly meetings, monthly dues, yearly anniversaries).
-- One row stores the series; the server expands occurrences for each requested range.
ALTER TABLE moadal_private.calendar_events
  ADD COLUMN recurrence text NOT NULL DEFAULT 'none';

-- Date#getTimezoneOffset() of the author when the series was saved. Monthly and yearly
-- repeats follow the author's wall-clock date, not the UTC date, near midnight.
ALTER TABLE moadal_private.calendar_events
  ADD COLUMN recurrence_offset_minutes integer NOT NULL DEFAULT 0;

ALTER TABLE moadal_private.calendar_events
  ADD CONSTRAINT calendar_events_recurrence_ck
  CHECK (recurrence IN ('none', 'weekly', 'monthly', 'yearly'));

CREATE INDEX calendar_events_team_recurring_idx
  ON moadal_private.calendar_events (team_id, start_at)
  WHERE recurrence <> 'none';
