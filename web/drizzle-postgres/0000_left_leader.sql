CREATE SCHEMA "moadal_private";
--> statement-breakpoint
CREATE TABLE "moadal_private"."admin_actions" (
	"id" text PRIMARY KEY NOT NULL,
	"actor_id" text,
	"action" text NOT NULL,
	"target" text NOT NULL,
	"created_at" bigint NOT NULL
);
--> statement-breakpoint
CREATE TABLE "moadal_private"."announcements" (
	"id" text PRIMARY KEY NOT NULL,
	"author_id" text,
	"author_nickname" text NOT NULL,
	"title" text NOT NULL,
	"content" text NOT NULL,
	"created_at" bigint NOT NULL,
	"updated_at" bigint NOT NULL
);
--> statement-breakpoint
CREATE TABLE "moadal_private"."calendar_events" (
	"id" text PRIMARY KEY NOT NULL,
	"team_id" text NOT NULL,
	"user_id" text NOT NULL,
	"title" text NOT NULL,
	"content" text DEFAULT '' NOT NULL,
	"category" text DEFAULT 'general' NOT NULL,
	"color" text DEFAULT 'green' NOT NULL,
	"start_at" bigint NOT NULL,
	"end_at" bigint NOT NULL,
	"all_day" boolean DEFAULT false NOT NULL,
	"start_reminder_minutes" integer,
	"notify_at_end" boolean DEFAULT false NOT NULL,
	"created_at" bigint NOT NULL,
	"updated_at" bigint NOT NULL
);
--> statement-breakpoint
CREATE TABLE "moadal_private"."comments" (
	"id" text PRIMARY KEY NOT NULL,
	"team_id" text NOT NULL,
	"photo_id" text NOT NULL,
	"user_id" text NOT NULL,
	"content" text NOT NULL,
	"created_at" bigint NOT NULL,
	"updated_at" bigint NOT NULL
);
--> statement-breakpoint
CREATE TABLE "moadal_private"."email_verification_tokens" (
	"id" text PRIMARY KEY NOT NULL,
	"user_id" text NOT NULL,
	"token_hash" text NOT NULL,
	"expires_at" bigint NOT NULL,
	"created_at" bigint NOT NULL
);
--> statement-breakpoint
CREATE TABLE "moadal_private"."login_attempts" (
	"key" text PRIMARY KEY NOT NULL,
	"failures" integer NOT NULL,
	"window_start" bigint NOT NULL,
	"blocked_until" bigint NOT NULL
);
--> statement-breakpoint
CREATE TABLE "moadal_private"."notifications" (
	"id" text PRIMARY KEY NOT NULL,
	"event_id" text NOT NULL,
	"team_id" text NOT NULL,
	"user_id" text NOT NULL,
	"kind" text NOT NULL,
	"title" text NOT NULL,
	"body" text NOT NULL,
	"due_at" bigint NOT NULL,
	"created_at" bigint NOT NULL,
	"read_at" bigint,
	"push_sent_at" bigint,
	"push_attempts" integer DEFAULT 0 NOT NULL
);
--> statement-breakpoint
CREATE TABLE "moadal_private"."oauth_accounts" (
	"provider" text NOT NULL,
	"subject" text NOT NULL,
	"user_id" text NOT NULL,
	"created_at" bigint NOT NULL,
	CONSTRAINT "oauth_accounts_provider_subject_pk" PRIMARY KEY("provider","subject")
);
--> statement-breakpoint
CREATE TABLE "moadal_private"."oauth_flows" (
	"state_hash" text PRIMARY KEY NOT NULL,
	"provider" text NOT NULL,
	"code_verifier" text,
	"nonce" text,
	"expires_at" bigint NOT NULL,
	"created_at" bigint NOT NULL
);
--> statement-breakpoint
CREATE TABLE "moadal_private"."pass_challenges" (
	"id" text PRIMARY KEY NOT NULL,
	"user_id" text NOT NULL,
	"expires_at" bigint NOT NULL,
	"created_at" bigint NOT NULL
);
--> statement-breakpoint
CREATE TABLE "moadal_private"."photos" (
	"id" text PRIMARY KEY NOT NULL,
	"team_id" text NOT NULL,
	"user_id" text NOT NULL,
	"file_path" text NOT NULL,
	"thumbnail_path" text NOT NULL,
	"file_size" integer NOT NULL,
	"file_type" text NOT NULL,
	"calendar_date" text,
	"created_at" bigint NOT NULL
);
--> statement-breakpoint
CREATE TABLE "moadal_private"."push_subscriptions" (
	"id" text PRIMARY KEY NOT NULL,
	"user_id" text NOT NULL,
	"endpoint" text NOT NULL,
	"p256dh" text NOT NULL,
	"auth" text NOT NULL,
	"expiration_time" bigint,
	"created_at" bigint NOT NULL,
	"updated_at" bigint NOT NULL
);
--> statement-breakpoint
CREATE TABLE "moadal_private"."sessions" (
	"id" text PRIMARY KEY NOT NULL,
	"user_id" text NOT NULL,
	"token_hash" text NOT NULL,
	"expires_at" bigint NOT NULL,
	"created_at" bigint NOT NULL
);
--> statement-breakpoint
CREATE TABLE "moadal_private"."signup_attempts" (
	"key" text PRIMARY KEY NOT NULL,
	"attempts" integer NOT NULL,
	"window_start" bigint NOT NULL
);
--> statement-breakpoint
CREATE TABLE "moadal_private"."sms_challenges" (
	"user_id" text PRIMARY KEY NOT NULL,
	"phone" text NOT NULL,
	"code_hash" text NOT NULL,
	"attempts" integer DEFAULT 0 NOT NULL,
	"expires_at" bigint NOT NULL,
	"created_at" bigint NOT NULL
);
--> statement-breakpoint
CREATE TABLE "moadal_private"."team_join_requests" (
	"id" text PRIMARY KEY NOT NULL,
	"team_id" text NOT NULL,
	"user_id" text NOT NULL,
	"status" text DEFAULT 'PENDING' NOT NULL,
	"requested_at" bigint NOT NULL,
	"reviewed_at" bigint,
	"reviewed_by" text
);
--> statement-breakpoint
CREATE TABLE "moadal_private"."team_members" (
	"id" text PRIMARY KEY NOT NULL,
	"team_id" text NOT NULL,
	"user_id" text NOT NULL,
	"role" text NOT NULL,
	"can_invite" boolean DEFAULT false NOT NULL,
	"team_nickname" text,
	"joined_at" bigint NOT NULL
);
--> statement-breakpoint
CREATE TABLE "moadal_private"."teams" (
	"id" text PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"invite_code" text NOT NULL,
	"invite_code_active" boolean DEFAULT false NOT NULL,
	"owner_id" text NOT NULL,
	"created_at" bigint NOT NULL
);
--> statement-breakpoint
CREATE TABLE "moadal_private"."users" (
	"id" text PRIMARY KEY NOT NULL,
	"email" text NOT NULL,
	"username" text,
	"password_hash" text NOT NULL,
	"nickname" text NOT NULL,
	"is_admin" boolean DEFAULT false NOT NULL,
	"verification_method" text DEFAULT 'email' NOT NULL,
	"email_verified_at" bigint,
	"phone_verified_at" bigint,
	"identity_verified_at" bigint,
	"suspended_at" bigint,
	"created_at" bigint NOT NULL
);
--> statement-breakpoint
CREATE TABLE "moadal_private"."verification_sessions" (
	"token_hash" text PRIMARY KEY NOT NULL,
	"user_id" text NOT NULL,
	"expires_at" bigint NOT NULL,
	"created_at" bigint NOT NULL
);
--> statement-breakpoint
ALTER TABLE "moadal_private"."admin_actions" ADD CONSTRAINT "admin_actions_actor_id_users_id_fk" FOREIGN KEY ("actor_id") REFERENCES "moadal_private"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "moadal_private"."announcements" ADD CONSTRAINT "announcements_author_id_users_id_fk" FOREIGN KEY ("author_id") REFERENCES "moadal_private"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "moadal_private"."calendar_events" ADD CONSTRAINT "calendar_events_team_id_teams_id_fk" FOREIGN KEY ("team_id") REFERENCES "moadal_private"."teams"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "moadal_private"."calendar_events" ADD CONSTRAINT "calendar_events_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "moadal_private"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "moadal_private"."comments" ADD CONSTRAINT "comments_team_id_teams_id_fk" FOREIGN KEY ("team_id") REFERENCES "moadal_private"."teams"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "moadal_private"."comments" ADD CONSTRAINT "comments_photo_id_photos_id_fk" FOREIGN KEY ("photo_id") REFERENCES "moadal_private"."photos"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "moadal_private"."comments" ADD CONSTRAINT "comments_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "moadal_private"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "moadal_private"."email_verification_tokens" ADD CONSTRAINT "email_verification_tokens_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "moadal_private"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "moadal_private"."notifications" ADD CONSTRAINT "notifications_event_id_calendar_events_id_fk" FOREIGN KEY ("event_id") REFERENCES "moadal_private"."calendar_events"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "moadal_private"."notifications" ADD CONSTRAINT "notifications_team_id_teams_id_fk" FOREIGN KEY ("team_id") REFERENCES "moadal_private"."teams"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "moadal_private"."notifications" ADD CONSTRAINT "notifications_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "moadal_private"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "moadal_private"."oauth_accounts" ADD CONSTRAINT "oauth_accounts_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "moadal_private"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "moadal_private"."pass_challenges" ADD CONSTRAINT "pass_challenges_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "moadal_private"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "moadal_private"."photos" ADD CONSTRAINT "photos_team_id_teams_id_fk" FOREIGN KEY ("team_id") REFERENCES "moadal_private"."teams"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "moadal_private"."photos" ADD CONSTRAINT "photos_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "moadal_private"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "moadal_private"."push_subscriptions" ADD CONSTRAINT "push_subscriptions_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "moadal_private"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "moadal_private"."sessions" ADD CONSTRAINT "sessions_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "moadal_private"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "moadal_private"."sms_challenges" ADD CONSTRAINT "sms_challenges_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "moadal_private"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "moadal_private"."team_join_requests" ADD CONSTRAINT "team_join_requests_team_id_teams_id_fk" FOREIGN KEY ("team_id") REFERENCES "moadal_private"."teams"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "moadal_private"."team_join_requests" ADD CONSTRAINT "team_join_requests_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "moadal_private"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "moadal_private"."team_join_requests" ADD CONSTRAINT "team_join_requests_reviewed_by_users_id_fk" FOREIGN KEY ("reviewed_by") REFERENCES "moadal_private"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "moadal_private"."team_members" ADD CONSTRAINT "team_members_team_id_teams_id_fk" FOREIGN KEY ("team_id") REFERENCES "moadal_private"."teams"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "moadal_private"."team_members" ADD CONSTRAINT "team_members_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "moadal_private"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "moadal_private"."teams" ADD CONSTRAINT "teams_owner_id_users_id_fk" FOREIGN KEY ("owner_id") REFERENCES "moadal_private"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "moadal_private"."verification_sessions" ADD CONSTRAINT "verification_sessions_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "moadal_private"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "admin_actions_created_idx" ON "moadal_private"."admin_actions" USING btree ("created_at");--> statement-breakpoint
CREATE INDEX "announcements_created_idx" ON "moadal_private"."announcements" USING btree ("created_at","id");--> statement-breakpoint
CREATE INDEX "calendar_events_team_start_idx" ON "moadal_private"."calendar_events" USING btree ("team_id","start_at");--> statement-breakpoint
CREATE INDEX "calendar_events_user_idx" ON "moadal_private"."calendar_events" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "comments_photo_created_idx" ON "moadal_private"."comments" USING btree ("photo_id","created_at");--> statement-breakpoint
CREATE INDEX "comments_team_idx" ON "moadal_private"."comments" USING btree ("team_id");--> statement-breakpoint
CREATE UNIQUE INDEX "email_verification_tokens_hash_uq" ON "moadal_private"."email_verification_tokens" USING btree ("token_hash");--> statement-breakpoint
CREATE INDEX "email_verification_tokens_user_idx" ON "moadal_private"."email_verification_tokens" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "email_verification_tokens_expiry_idx" ON "moadal_private"."email_verification_tokens" USING btree ("expires_at");--> statement-breakpoint
CREATE UNIQUE INDEX "notifications_event_user_kind_due_uq" ON "moadal_private"."notifications" USING btree ("event_id","user_id","kind","due_at");--> statement-breakpoint
CREATE INDEX "notifications_user_created_idx" ON "moadal_private"."notifications" USING btree ("user_id","created_at");--> statement-breakpoint
CREATE INDEX "notifications_push_pending_idx" ON "moadal_private"."notifications" USING btree ("push_sent_at","push_attempts","due_at");--> statement-breakpoint
CREATE INDEX "oauth_accounts_user_idx" ON "moadal_private"."oauth_accounts" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "oauth_flows_expiry_idx" ON "moadal_private"."oauth_flows" USING btree ("expires_at");--> statement-breakpoint
CREATE INDEX "pass_challenges_user_idx" ON "moadal_private"."pass_challenges" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "pass_challenges_expiry_idx" ON "moadal_private"."pass_challenges" USING btree ("expires_at");--> statement-breakpoint
CREATE INDEX "photos_team_created_idx" ON "moadal_private"."photos" USING btree ("team_id","created_at");--> statement-breakpoint
CREATE INDEX "photos_team_calendar_date_idx" ON "moadal_private"."photos" USING btree ("team_id","calendar_date");--> statement-breakpoint
CREATE INDEX "photos_user_idx" ON "moadal_private"."photos" USING btree ("user_id");--> statement-breakpoint
CREATE UNIQUE INDEX "push_subscriptions_endpoint_uq" ON "moadal_private"."push_subscriptions" USING btree ("endpoint");--> statement-breakpoint
CREATE INDEX "push_subscriptions_user_idx" ON "moadal_private"."push_subscriptions" USING btree ("user_id");--> statement-breakpoint
CREATE UNIQUE INDEX "sessions_token_hash_uq" ON "moadal_private"."sessions" USING btree ("token_hash");--> statement-breakpoint
CREATE INDEX "sessions_user_idx" ON "moadal_private"."sessions" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "sessions_expiry_idx" ON "moadal_private"."sessions" USING btree ("expires_at");--> statement-breakpoint
CREATE INDEX "signup_attempts_window_idx" ON "moadal_private"."signup_attempts" USING btree ("window_start");--> statement-breakpoint
CREATE INDEX "sms_challenges_expiry_idx" ON "moadal_private"."sms_challenges" USING btree ("expires_at");--> statement-breakpoint
CREATE UNIQUE INDEX "team_join_requests_team_user_uq" ON "moadal_private"."team_join_requests" USING btree ("team_id","user_id");--> statement-breakpoint
CREATE INDEX "team_join_requests_team_status_idx" ON "moadal_private"."team_join_requests" USING btree ("team_id","status","requested_at");--> statement-breakpoint
CREATE INDEX "team_join_requests_user_idx" ON "moadal_private"."team_join_requests" USING btree ("user_id");--> statement-breakpoint
CREATE UNIQUE INDEX "team_members_team_user_uq" ON "moadal_private"."team_members" USING btree ("team_id","user_id");--> statement-breakpoint
CREATE INDEX "team_members_user_idx" ON "moadal_private"."team_members" USING btree ("user_id");--> statement-breakpoint
CREATE UNIQUE INDEX "teams_invite_code_uq" ON "moadal_private"."teams" USING btree ("invite_code");--> statement-breakpoint
CREATE INDEX "teams_owner_idx" ON "moadal_private"."teams" USING btree ("owner_id");--> statement-breakpoint
CREATE UNIQUE INDEX "users_email_uq" ON "moadal_private"."users" USING btree ("email");--> statement-breakpoint
CREATE UNIQUE INDEX "users_username_uq" ON "moadal_private"."users" USING btree ("username");--> statement-breakpoint
CREATE INDEX "verification_sessions_user_idx" ON "moadal_private"."verification_sessions" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "verification_sessions_expiry_idx" ON "moadal_private"."verification_sessions" USING btree ("expires_at");