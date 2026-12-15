import { sql } from "drizzle-orm";
import { bigint, boolean, check, index, integer, pgSchema, primaryKey, text, uniqueIndex, type AnyPgColumn } from "drizzle-orm/pg-core";

export const moadalPrivate = pgSchema("moadal_private");

// Dates are UTC Unix milliseconds throughout the database.
export const users = moadalPrivate.table("users", {
  id: text("id").primaryKey(),
  email: text("email").notNull(),
  username: text("username"),
  passwordHash: text("password_hash").notNull(),
  nickname: text("nickname").notNull(),
  isAdmin: boolean("is_admin").notNull().default(false),
  verificationMethod: text("verification_method").$type<"password" | "email" | "sms" | "pass" | "google" | "kakao" | "test">().notNull().default("email"),
  emailVerifiedAt: bigint("email_verified_at", { mode: "number" }),
  phoneVerifiedAt: bigint("phone_verified_at", { mode: "number" }),
  identityVerifiedAt: bigint("identity_verified_at", { mode: "number" }),
  suspendedAt: bigint("suspended_at", { mode: "number" }),
  // Set after an administrator issues a temporary password.
  passwordChangeRequired: boolean("password_change_required").notNull().default(false),
  createdAt: bigint("created_at", { mode: "number" }).notNull(),
}, (table) => [
  uniqueIndex("users_email_uq").on(table.email),
  uniqueIndex("users_username_uq").on(table.username),
]);

export const adminActions = moadalPrivate.table("admin_actions", {
  id: text("id").primaryKey(),
  actorId: text("actor_id").references(() => users.id, { onDelete: "set null" }),
  action: text("action").notNull(),
  target: text("target").notNull(),
  createdAt: bigint("created_at", { mode: "number" }).notNull(),
}, (table) => [index("admin_actions_created_idx").on(table.createdAt)]);

/** Site-wide update notices. The author name is retained if an account is later removed. */
export const announcements = moadalPrivate.table("announcements", {
  id: text("id").primaryKey(),
  authorId: text("author_id").references(() => users.id, { onDelete: "set null" }),
  authorNickname: text("author_nickname").notNull(),
  title: text("title").notNull(),
  content: text("content").notNull(),
  createdAt: bigint("created_at", { mode: "number" }).notNull(),
  updatedAt: bigint("updated_at", { mode: "number" }).notNull(),
}, (table) => [index("announcements_created_idx").on(table.createdAt, table.id)]);

export const sessions = moadalPrivate.table("sessions", {
  id: text("id").primaryKey(),
  userId: text("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  tokenHash: text("token_hash").notNull(),
  expiresAt: bigint("expires_at", { mode: "number" }).notNull(),
  createdAt: bigint("created_at", { mode: "number" }).notNull(),
}, (table) => [
  uniqueIndex("sessions_token_hash_uq").on(table.tokenHash),
  index("sessions_user_idx").on(table.userId),
  index("sessions_expiry_idx").on(table.expiresAt),
]);

export const loginAttempts = moadalPrivate.table("login_attempts", {
  key: text("key").primaryKey(),
  scope: text("scope").$type<"pair" | "account" | "ip" | "legacy">().notNull().default("legacy"),
  accountUserId: text("account_user_id").references(() => users.id, { onDelete: "set null" }),
  failures: integer("failures").notNull(),
  windowStart: bigint("window_start", { mode: "number" }).notNull(),
  blockedUntil: bigint("blocked_until", { mode: "number" }).notNull(),
}, (table) => [index("login_attempts_blocked_until_idx").on(table.blockedUntil)]);

export const signupAttempts = moadalPrivate.table("signup_attempts", {
  key: text("key").primaryKey(),
  attempts: integer("attempts").notNull(),
  windowStart: bigint("window_start", { mode: "number" }).notNull(),
}, (table) => [
  index("signup_attempts_window_idx").on(table.windowStart),
]);

export const emailVerificationTokens = moadalPrivate.table("email_verification_tokens", {
  id: text("id").primaryKey(),
  userId: text("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  tokenHash: text("token_hash").notNull(),
  expiresAt: bigint("expires_at", { mode: "number" }).notNull(),
  createdAt: bigint("created_at", { mode: "number" }).notNull(),
}, (table) => [
  uniqueIndex("email_verification_tokens_hash_uq").on(table.tokenHash),
  index("email_verification_tokens_user_idx").on(table.userId),
  index("email_verification_tokens_expiry_idx").on(table.expiresAt),
]);

export const verificationSessions = moadalPrivate.table("verification_sessions", {
  tokenHash: text("token_hash").primaryKey(),
  userId: text("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  expiresAt: bigint("expires_at", { mode: "number" }).notNull(),
  createdAt: bigint("created_at", { mode: "number" }).notNull(),
}, (table) => [
  index("verification_sessions_user_idx").on(table.userId),
  index("verification_sessions_expiry_idx").on(table.expiresAt),
]);

export const smsChallenges = moadalPrivate.table("sms_challenges", {
  userId: text("user_id").primaryKey().references(() => users.id, { onDelete: "cascade" }),
  phone: text("phone").notNull(),
  codeHash: text("code_hash").notNull(),
  attempts: integer("attempts").notNull().default(0),
  expiresAt: bigint("expires_at", { mode: "number" }).notNull(),
  createdAt: bigint("created_at", { mode: "number" }).notNull(),
}, (table) => [index("sms_challenges_expiry_idx").on(table.expiresAt)]);

export const passChallenges = moadalPrivate.table("pass_challenges", {
  id: text("id").primaryKey(),
  userId: text("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  expiresAt: bigint("expires_at", { mode: "number" }).notNull(),
  createdAt: bigint("created_at", { mode: "number" }).notNull(),
}, (table) => [
  index("pass_challenges_user_idx").on(table.userId),
  index("pass_challenges_expiry_idx").on(table.expiresAt),
]);

/** Provider subjects are the login keys; provider email addresses are never used to link accounts. */
export const oauthAccounts = moadalPrivate.table("oauth_accounts", {
  provider: text("provider").$type<"google" | "kakao">().notNull(),
  subject: text("subject").notNull(),
  userId: text("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  createdAt: bigint("created_at", { mode: "number" }).notNull(),
}, (table) => [
  primaryKey({ columns: [table.provider, table.subject] }),
  index("oauth_accounts_user_idx").on(table.userId),
]);

/** One-use state records bind the provider callback to the initiating browser. */
export const oauthFlows = moadalPrivate.table("oauth_flows", {
  stateHash: text("state_hash").primaryKey(),
  provider: text("provider").$type<"google" | "kakao">().notNull(),
  codeVerifier: text("code_verifier"),
  nonce: text("nonce"),
  expiresAt: bigint("expires_at", { mode: "number" }).notNull(),
  createdAt: bigint("created_at", { mode: "number" }).notNull(),
}, (table) => [index("oauth_flows_expiry_idx").on(table.expiresAt)]);

export const teams = moadalPrivate.table("teams", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  inviteCode: text("invite_code").notNull(),
  // Previously every member could read the shared code. Existing codes stay inactive
  // until the owner replaces them, so remembered codes cannot bypass new permissions.
  inviteCodeActive: boolean("invite_code_active").notNull().default(false),
  ownerId: text("owner_id").notNull().references(() => users.id),
  createdAt: bigint("created_at", { mode: "number" }).notNull(),
}, (table) => [
  uniqueIndex("teams_invite_code_uq").on(table.inviteCode),
  index("teams_owner_idx").on(table.ownerId),
]);

export const teamMembers = moadalPrivate.table("team_members", {
  id: text("id").primaryKey(),
  teamId: text("team_id").notNull().references(() => teams.id, { onDelete: "cascade" }),
  userId: text("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  role: text("role").$type<"OWNER" | "MEMBER">().notNull(),
  canInvite: boolean("can_invite").notNull().default(false),
  // A team-specific display name; null uses the account's current nickname.
  teamNickname: text("team_nickname"),
  // The team opened first after login; leaving the team removes it with the row.
  isDefault: boolean("is_default").notNull().default(false),
  joinedAt: bigint("joined_at", { mode: "number" }).notNull(),
}, (table) => [
  uniqueIndex("team_members_team_user_uq").on(table.teamId, table.userId),
  index("team_members_user_idx").on(table.userId),
  uniqueIndex("team_members_user_default_uq").on(table.userId).where(sql`${table.isDefault}`),
]);

export const teamJoinRequests = moadalPrivate.table("team_join_requests", {
  id: text("id").primaryKey(),
  teamId: text("team_id").notNull().references(() => teams.id, { onDelete: "cascade" }),
  userId: text("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  status: text("status").$type<"PENDING" | "APPROVED" | "REJECTED">().notNull().default("PENDING"),
  requestedAt: bigint("requested_at", { mode: "number" }).notNull(),
  reviewedAt: bigint("reviewed_at", { mode: "number" }),
  reviewedBy: text("reviewed_by").references(() => users.id, { onDelete: "set null" }),
}, (table) => [
  uniqueIndex("team_join_requests_team_user_uq").on(table.teamId, table.userId),
  index("team_join_requests_team_status_idx").on(table.teamId, table.status, table.requestedAt),
  index("team_join_requests_user_idx").on(table.userId),
]);

export const calendarEvents = moadalPrivate.table("calendar_events", {
  id: text("id").primaryKey(),
  teamId: text("team_id").notNull().references(() => teams.id, { onDelete: "cascade" }),
  userId: text("user_id").notNull().references(() => users.id),
  title: text("title").notNull(),
  content: text("content").notNull().default(""),
  category: text("category").$type<"general" | "meeting" | "trip" | "anniversary" | "other">().notNull().default("general"),
  color: text("color").$type<"green" | "peach" | "lavender" | "blue" | "rose">().notNull().default("green"),
  startAt: bigint("start_at", { mode: "number" }).notNull(),
  endAt: bigint("end_at", { mode: "number" }).notNull(),
  allDay: boolean("all_day").notNull().default(false),
  startReminderMinutes: integer("start_reminder_minutes").$type<0 | 10 | 30 | null>(),
  notifyAtEnd: boolean("notify_at_end").notNull().default(false),
  // One row is the whole series; occurrences are expanded per requested range.
  recurrence: text("recurrence").$type<"none" | "weekly" | "monthly" | "yearly">().notNull().default("none"),
  // Date#getTimezoneOffset() of the author when saved; repeats follow that wall-clock date.
  recurrenceOffsetMinutes: integer("recurrence_offset_minutes").notNull().default(0),
  createdAt: bigint("created_at", { mode: "number" }).notNull(),
  updatedAt: bigint("updated_at", { mode: "number" }).notNull(),
}, (table) => [
  index("calendar_events_team_start_idx").on(table.teamId, table.startAt),
  index("calendar_events_user_idx").on(table.userId),
  index("calendar_events_team_recurring_idx").on(table.teamId, table.startAt).where(sql`${table.recurrence} <> 'none'`),
  check("calendar_events_recurrence_ck", sql`${table.recurrence} IN ('none', 'weekly', 'monthly', 'yearly')`),
]);

/** Delivered reminders remain visible in the member's notification center. */
export const notifications = moadalPrivate.table("notifications", {
  id: text("id").primaryKey(),
  // Reminders point at an event; comment notifications point at a photo.
  eventId: text("event_id").references(() => calendarEvents.id, { onDelete: "cascade" }),
  photoId: text("photo_id").references((): AnyPgColumn => photos.id, { onDelete: "cascade" }),
  teamId: text("team_id").notNull().references(() => teams.id, { onDelete: "cascade" }),
  userId: text("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  kind: text("kind").$type<"START" | "END" | "COMMENT" | "EVENT_COMMENT">().notNull(),
  title: text("title").notNull(),
  body: text("body").notNull(),
  dueAt: bigint("due_at", { mode: "number" }).notNull(),
  createdAt: bigint("created_at", { mode: "number" }).notNull(),
  readAt: bigint("read_at", { mode: "number" }),
  pushSentAt: bigint("push_sent_at", { mode: "number" }),
  pushAttempts: integer("push_attempts").notNull().default(0),
}, (table) => [
  uniqueIndex("notifications_event_user_kind_due_uq").on(table.eventId, table.userId, table.kind, table.dueAt),
  index("notifications_user_created_idx").on(table.userId, table.createdAt),
  index("notifications_push_pending_idx").on(table.pushSentAt, table.pushAttempts, table.dueAt),
]);

export const pushSubscriptions = moadalPrivate.table("push_subscriptions", {
  id: text("id").primaryKey(),
  userId: text("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  endpoint: text("endpoint").notNull(),
  p256dh: text("p256dh").notNull(),
  auth: text("auth").notNull(),
  expirationTime: bigint("expiration_time", { mode: "number" }),
  createdAt: bigint("created_at", { mode: "number" }).notNull(),
  updatedAt: bigint("updated_at", { mode: "number" }).notNull(),
}, (table) => [
  uniqueIndex("push_subscriptions_endpoint_uq").on(table.endpoint),
  index("push_subscriptions_user_idx").on(table.userId),
]);

export const photos = moadalPrivate.table("photos", {
  id: text("id").primaryKey(),
  teamId: text("team_id").notNull().references(() => teams.id, { onDelete: "cascade" }),
  userId: text("user_id").notNull().references(() => users.id),
  filePath: text("file_path").notNull(),
  thumbnailPath: text("thumbnail_path").notNull(),
  fileSize: integer("file_size").notNull(),
  fileType: text("file_type").notNull(),
  // Calendar uploads keep their chosen local day; older album uploads use createdAt.
  calendarDate: text("calendar_date"),
  isCalendarCover: boolean("is_calendar_cover").notNull().default(false),
  // Optional link to the team event the photo belongs to (a trip, a meeting).
  eventId: text("event_id").references(() => calendarEvents.id, { onDelete: "set null" }),
  createdAt: bigint("created_at", { mode: "number" }).notNull(),
}, (table) => [
  index("photos_team_created_idx").on(table.teamId, table.createdAt),
  index("photos_team_calendar_date_idx").on(table.teamId, table.calendarDate),
  index("photos_team_event_idx").on(table.teamId, table.eventId).where(sql`${table.eventId} IS NOT NULL`),
  uniqueIndex("photos_team_calendar_cover_uq").on(table.teamId, table.calendarDate).where(sql`${table.isCalendarCover}`),
  check("photos_cover_date_ck", sql`not ${table.isCalendarCover} or ${table.calendarDate} is not null`),
  index("photos_user_idx").on(table.userId),
]);

export const comments = moadalPrivate.table("comments", {
  id: text("id").primaryKey(),
  teamId: text("team_id").notNull().references(() => teams.id, { onDelete: "cascade" }),
  photoId: text("photo_id").notNull().references(() => photos.id, { onDelete: "cascade" }),
  userId: text("user_id").notNull().references(() => users.id),
  content: text("content").notNull(),
  createdAt: bigint("created_at", { mode: "number" }).notNull(),
  updatedAt: bigint("updated_at", { mode: "number" }).notNull(),
}, (table) => [
  index("comments_photo_created_idx").on(table.photoId, table.createdAt),
  index("comments_team_idx").on(table.teamId),
]);

// Storage objects queued for deletion after their photo rows were removed.
export const storageDeletions = moadalPrivate.table("storage_deletions", {
  path: text("path").primaryKey(),
  createdAt: bigint("created_at", { mode: "number" }).notNull(),
  attempts: integer("attempts").notNull().default(0),
  nextAttemptAt: bigint("next_attempt_at", { mode: "number" }).notNull(),
}, (table) => [
  index("storage_deletions_next_attempt_idx").on(table.nextAttemptAt),
]);

export const RSVP_STATUSES = ["yes", "no", "maybe"] as const;
export type RsvpStatus = (typeof RSVP_STATUSES)[number];

// One attendance answer per member per occurrence (0 for a one-off event).
export const eventRsvps = moadalPrivate.table("event_rsvps", {
  eventId: text("event_id").notNull().references(() => calendarEvents.id, { onDelete: "cascade" }),
  occurrenceAt: bigint("occurrence_at", { mode: "number" }).notNull().default(0),
  userId: text("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  teamId: text("team_id").notNull().references(() => teams.id, { onDelete: "cascade" }),
  status: text("status").$type<RsvpStatus>().notNull(),
  updatedAt: bigint("updated_at", { mode: "number" }).notNull(),
}, (table) => [
  primaryKey({ columns: [table.eventId, table.occurrenceAt, table.userId] }),
  index("event_rsvps_team_user_idx").on(table.teamId, table.userId),
  check("event_rsvps_status_ck", sql`${table.status} in ('yes', 'no', 'maybe')`),
]);

/** One-time account recovery codes; only "<user id>:<code>" digests are stored. */
export const recoveryCodes = moadalPrivate.table("recovery_codes", {
  id: text("id").primaryKey(),
  userId: text("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  codeHash: text("code_hash").notNull(),
  usedAt: bigint("used_at", { mode: "number" }),
  createdAt: bigint("created_at", { mode: "number" }).notNull(),
}, (table) => [
  uniqueIndex("recovery_codes_hash_uq").on(table.codeHash),
  index("recovery_codes_user_idx").on(table.userId),
]);

export const REACTION_KINDS = ["heart", "like", "laugh", "wow", "touched"] as const;
export type ReactionKind = (typeof REACTION_KINDS)[number];

/** One reaction per member per photo. */
export const photoReactions = moadalPrivate.table("photo_reactions", {
  photoId: text("photo_id").notNull().references(() => photos.id, { onDelete: "cascade" }),
  userId: text("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  teamId: text("team_id").notNull().references(() => teams.id, { onDelete: "cascade" }),
  kind: text("kind").$type<ReactionKind>().notNull(),
  createdAt: bigint("created_at", { mode: "number" }).notNull(),
}, (table) => [
  primaryKey({ columns: [table.photoId, table.userId] }),
  index("photo_reactions_team_idx").on(table.teamId),
  index("photo_reactions_user_idx").on(table.userId),
  check("photo_reactions_kind_ck", sql`${table.kind} in ('heart', 'like', 'laugh', 'wow', 'touched')`),
]);

/** Comments on an event (all occurrences of a repeating one). */
export const eventComments = moadalPrivate.table("event_comments", {
  id: text("id").primaryKey(),
  eventId: text("event_id").notNull().references(() => calendarEvents.id, { onDelete: "cascade" }),
  teamId: text("team_id").notNull().references(() => teams.id, { onDelete: "cascade" }),
  userId: text("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  content: text("content").notNull(),
  createdAt: bigint("created_at", { mode: "number" }).notNull(),
  updatedAt: bigint("updated_at", { mode: "number" }).notNull(),
}, (table) => [
  index("event_comments_event_created_idx").on(table.eventId, table.createdAt, table.id),
  index("event_comments_user_idx").on(table.userId),
  check("event_comments_content_ck", sql`char_length(${table.content}) between 1 and 500`),
]);

/** Things to bring or do for an event. */
export const eventChecklistItems = moadalPrivate.table("event_checklist_items", {
  id: text("id").primaryKey(),
  eventId: text("event_id").notNull().references(() => calendarEvents.id, { onDelete: "cascade" }),
  teamId: text("team_id").notNull().references(() => teams.id, { onDelete: "cascade" }),
  title: text("title").notNull(),
  assigneeId: text("assignee_id").references(() => users.id, { onDelete: "set null" }),
  doneAt: bigint("done_at", { mode: "number" }),
  doneBy: text("done_by").references(() => users.id, { onDelete: "set null" }),
  createdBy: text("created_by").notNull().references(() => users.id, { onDelete: "cascade" }),
  createdAt: bigint("created_at", { mode: "number" }).notNull(),
}, (table) => [
  index("event_checklist_event_created_idx").on(table.eventId, table.createdAt, table.id),
  index("event_checklist_team_idx").on(table.teamId),
  index("event_checklist_created_by_idx").on(table.createdBy),
  check("event_checklist_title_ck", sql`char_length(${table.title}) between 1 and 100`),
]);

/** A shared cost in whole won, split evenly between its participants. */
export const eventExpenses = moadalPrivate.table("event_expenses", {
  id: text("id").primaryKey(),
  eventId: text("event_id").notNull().references(() => calendarEvents.id, { onDelete: "cascade" }),
  teamId: text("team_id").notNull().references(() => teams.id, { onDelete: "cascade" }),
  title: text("title").notNull(),
  amount: integer("amount").notNull(),
  payerId: text("payer_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  createdBy: text("created_by").notNull().references(() => users.id, { onDelete: "cascade" }),
  createdAt: bigint("created_at", { mode: "number" }).notNull(),
}, (table) => [
  index("event_expenses_event_created_idx").on(table.eventId, table.createdAt, table.id),
  index("event_expenses_team_idx").on(table.teamId),
  index("event_expenses_payer_idx").on(table.payerId),
  index("event_expenses_created_by_idx").on(table.createdBy),
  check("event_expenses_title_ck", sql`char_length(${table.title}) between 1 and 60`),
  check("event_expenses_amount_ck", sql`${table.amount} between 1 and 100000000`),
]);

export const eventExpenseShares = moadalPrivate.table("event_expense_shares", {
  expenseId: text("expense_id").notNull().references(() => eventExpenses.id, { onDelete: "cascade" }),
  userId: text("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
}, (table) => [
  primaryKey({ columns: [table.expenseId, table.userId] }),
  index("event_expense_shares_user_idx").on(table.userId),
]);
