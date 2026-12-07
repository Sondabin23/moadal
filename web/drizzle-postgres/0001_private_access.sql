-- Browser clients must never query the application tables directly. Every
-- request goes through the Next.js API, which checks sessions and team roles.
REVOKE ALL ON SCHEMA moadal_private FROM PUBLIC, anon, authenticated;
REVOKE ALL ON ALL TABLES IN SCHEMA moadal_private FROM PUBLIC, anon, authenticated;
ALTER DEFAULT PRIVILEGES IN SCHEMA moadal_private REVOKE ALL ON TABLES FROM PUBLIC, anon, authenticated;

ALTER TABLE moadal_private.admin_actions ENABLE ROW LEVEL SECURITY;
ALTER TABLE moadal_private.announcements ENABLE ROW LEVEL SECURITY;
ALTER TABLE moadal_private.calendar_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE moadal_private.comments ENABLE ROW LEVEL SECURITY;
ALTER TABLE moadal_private.email_verification_tokens ENABLE ROW LEVEL SECURITY;
ALTER TABLE moadal_private.login_attempts ENABLE ROW LEVEL SECURITY;
ALTER TABLE moadal_private.notifications ENABLE ROW LEVEL SECURITY;
ALTER TABLE moadal_private.oauth_accounts ENABLE ROW LEVEL SECURITY;
ALTER TABLE moadal_private.oauth_flows ENABLE ROW LEVEL SECURITY;
ALTER TABLE moadal_private.pass_challenges ENABLE ROW LEVEL SECURITY;
ALTER TABLE moadal_private.photos ENABLE ROW LEVEL SECURITY;
ALTER TABLE moadal_private.push_subscriptions ENABLE ROW LEVEL SECURITY;
ALTER TABLE moadal_private.sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE moadal_private.signup_attempts ENABLE ROW LEVEL SECURITY;
ALTER TABLE moadal_private.sms_challenges ENABLE ROW LEVEL SECURITY;
ALTER TABLE moadal_private.team_join_requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE moadal_private.team_members ENABLE ROW LEVEL SECURITY;
ALTER TABLE moadal_private.teams ENABLE ROW LEVEL SECURITY;
ALTER TABLE moadal_private.users ENABLE ROW LEVEL SECURITY;
ALTER TABLE moadal_private.verification_sessions ENABLE ROW LEVEL SECURITY;
