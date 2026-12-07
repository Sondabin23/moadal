-- The Vercel server uses a dedicated SQL role. Browser roles remain denied.
CREATE ROLE moadal_app NOLOGIN NOINHERIT;
GRANT USAGE ON SCHEMA moadal_private TO moadal_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA moadal_private TO moadal_app;
ALTER DEFAULT PRIVILEGES IN SCHEMA moadal_private
  GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO moadal_app;

-- The Next.js API is the only holder of this role's credentials and checks
-- the signed-in user's team membership before each private data operation.
DO $$
DECLARE t text;
BEGIN
  FOR t IN SELECT tablename FROM pg_tables WHERE schemaname = 'moadal_private' LOOP
    EXECUTE format('CREATE POLICY moadal_app_server ON moadal_private.%I FOR ALL TO moadal_app USING (true) WITH CHECK (true)', t);
  END LOOP;
END $$;
