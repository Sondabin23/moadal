-- Event comments, a shared checklist and expense splitting for an event.
-- All three belong to the whole event (every occurrence of a repeating one).

CREATE TABLE moadal_private.event_comments (
  id text PRIMARY KEY,
  event_id text NOT NULL REFERENCES moadal_private.calendar_events(id) ON DELETE CASCADE,
  team_id text NOT NULL REFERENCES moadal_private.teams(id) ON DELETE CASCADE,
  user_id text NOT NULL REFERENCES moadal_private.users(id) ON DELETE CASCADE,
  content text NOT NULL,
  created_at bigint NOT NULL,
  updated_at bigint NOT NULL,
  CONSTRAINT event_comments_content_ck CHECK (char_length(content) BETWEEN 1 AND 500)
);
CREATE INDEX event_comments_event_created_idx ON moadal_private.event_comments (event_id, created_at, id);

-- Things to bring or do. Anyone in the team can tick an item or take it on.
CREATE TABLE moadal_private.event_checklist_items (
  id text PRIMARY KEY,
  event_id text NOT NULL REFERENCES moadal_private.calendar_events(id) ON DELETE CASCADE,
  team_id text NOT NULL REFERENCES moadal_private.teams(id) ON DELETE CASCADE,
  title text NOT NULL,
  assignee_id text REFERENCES moadal_private.users(id) ON DELETE SET NULL,
  done_at bigint,
  done_by text REFERENCES moadal_private.users(id) ON DELETE SET NULL,
  created_by text NOT NULL REFERENCES moadal_private.users(id) ON DELETE CASCADE,
  created_at bigint NOT NULL,
  CONSTRAINT event_checklist_title_ck CHECK (char_length(title) BETWEEN 1 AND 100)
);
CREATE INDEX event_checklist_event_created_idx ON moadal_private.event_checklist_items (event_id, created_at, id);
CREATE INDEX event_checklist_team_idx ON moadal_private.event_checklist_items (team_id);

-- Shared costs in whole won. Each expense is split evenly between its participants;
-- the settlement is computed on read, nothing is paid through the service.
CREATE TABLE moadal_private.event_expenses (
  id text PRIMARY KEY,
  event_id text NOT NULL REFERENCES moadal_private.calendar_events(id) ON DELETE CASCADE,
  team_id text NOT NULL REFERENCES moadal_private.teams(id) ON DELETE CASCADE,
  title text NOT NULL,
  amount integer NOT NULL,
  payer_id text NOT NULL REFERENCES moadal_private.users(id) ON DELETE CASCADE,
  created_by text NOT NULL REFERENCES moadal_private.users(id) ON DELETE CASCADE,
  created_at bigint NOT NULL,
  CONSTRAINT event_expenses_title_ck CHECK (char_length(title) BETWEEN 1 AND 60),
  CONSTRAINT event_expenses_amount_ck CHECK (amount BETWEEN 1 AND 100000000)
);
CREATE INDEX event_expenses_event_created_idx ON moadal_private.event_expenses (event_id, created_at, id);
CREATE INDEX event_expenses_team_idx ON moadal_private.event_expenses (team_id);

CREATE TABLE moadal_private.event_expense_shares (
  expense_id text NOT NULL REFERENCES moadal_private.event_expenses(id) ON DELETE CASCADE,
  user_id text NOT NULL REFERENCES moadal_private.users(id) ON DELETE CASCADE,
  PRIMARY KEY (expense_id, user_id)
);
CREATE INDEX event_expense_shares_user_idx ON moadal_private.event_expense_shares (user_id);

-- Foreign keys added by this migration that Postgres does not index on its own.
CREATE INDEX event_comments_user_idx ON moadal_private.event_comments (user_id);
CREATE INDEX event_checklist_assignee_idx ON moadal_private.event_checklist_items (assignee_id) WHERE assignee_id IS NOT NULL;
CREATE INDEX event_checklist_done_by_idx ON moadal_private.event_checklist_items (done_by) WHERE done_by IS NOT NULL;
CREATE INDEX event_checklist_created_by_idx ON moadal_private.event_checklist_items (created_by);
CREATE INDEX event_expenses_payer_idx ON moadal_private.event_expenses (payer_id);
CREATE INDEX event_expenses_created_by_idx ON moadal_private.event_expenses (created_by);

REVOKE ALL ON moadal_private.event_comments FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON moadal_private.event_comments TO moadal_app;
ALTER TABLE moadal_private.event_comments ENABLE ROW LEVEL SECURITY;
CREATE POLICY moadal_app_server ON moadal_private.event_comments
  FOR ALL TO moadal_app USING (true) WITH CHECK (true);

REVOKE ALL ON moadal_private.event_checklist_items FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON moadal_private.event_checklist_items TO moadal_app;
ALTER TABLE moadal_private.event_checklist_items ENABLE ROW LEVEL SECURITY;
CREATE POLICY moadal_app_server ON moadal_private.event_checklist_items
  FOR ALL TO moadal_app USING (true) WITH CHECK (true);

REVOKE ALL ON moadal_private.event_expenses FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON moadal_private.event_expenses TO moadal_app;
ALTER TABLE moadal_private.event_expenses ENABLE ROW LEVEL SECURITY;
CREATE POLICY moadal_app_server ON moadal_private.event_expenses
  FOR ALL TO moadal_app USING (true) WITH CHECK (true);

REVOKE ALL ON moadal_private.event_expense_shares FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON moadal_private.event_expense_shares TO moadal_app;
ALTER TABLE moadal_private.event_expense_shares ENABLE ROW LEVEL SECURITY;
CREATE POLICY moadal_app_server ON moadal_private.event_expense_shares
  FOR ALL TO moadal_app USING (true) WITH CHECK (true);
