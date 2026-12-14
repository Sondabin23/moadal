import { buildPushPayload } from "@block65/webcrypto-web-push";
import { and, count, desc, eq, gt, isNotNull, isNull, lt, lte, ne, or, sql } from "drizzle-orm";
import { z } from "zod";
import { getDb } from "@/db";
import { calendarEvents, notifications, pushSubscriptions, teamMembers, users } from "@/db/schema";
import type { User } from "./auth";
import { HttpError } from "./http";
import { expandOccurrences } from "./recurrence";

type Notification = typeof notifications.$inferSelect;
type PushSubscription = typeof pushSubscriptions.$inferSelect;
type Database = ReturnType<typeof getDb>;

const LOOKBACK_MS = 7 * 24 * 60 * 60 * 1000;
const PUSH_LOOKBACK_MS = 60 * 60 * 1000;
const MAX_PUSH_ATTEMPTS = 3;
const config = process.env;

function vapid() {
  return {
    deliveryEnabled: config.MOADAL_PUSH_DELIVERY_ENABLED === "1",
    subject: config.MOADAL_VAPID_SUBJECT?.trim(),
    publicKey: config.MOADAL_VAPID_PUBLIC_KEY?.trim(),
    privateKey: config.MOADAL_VAPID_PRIVATE_KEY?.trim(),
  };
}

export function pushConfig() {
  const { deliveryEnabled, subject, publicKey, privateKey } = vapid();
  const available = Boolean(deliveryEnabled && subject && publicKey && privateKey);
  return { available, publicKey: available ? publicKey! : null };
}

function serialize(row: Notification) {
  return {
    id: row.id,
    eventId: row.eventId,
    photoId: row.photoId,
    teamId: row.teamId,
    kind: row.kind,
    title: row.title,
    body: row.body,
    dueAt: new Date(row.dueAt).toISOString(),
    readAt: row.readAt === null ? null : new Date(row.readAt).toISOString(),
  };
}

/** The unique index makes GET and scheduled materialization safe to race. */
export async function materializeDueNotifications(now = Date.now(), userId?: string, db: Database = getDb()) {
  const oldest = now - LOOKBACK_MS;
  const userFilter = userId ? sql`AND tm.user_id = ${userId}` : sql``;
  await db.execute(sql`
    INSERT INTO ${notifications} (id,event_id,team_id,user_id,kind,title,body,due_at,created_at,push_attempts)
    SELECT gen_random_uuid()::text,e.id,e.team_id,tm.user_id,'START',
      e.title,'일정이 곧 시작됩니다.',e.start_at-e.start_reminder_minutes*60000,${now},0
    FROM ${calendarEvents} e
    JOIN ${teamMembers} tm ON tm.team_id=e.team_id
    JOIN ${users} u ON u.id=tm.user_id
    WHERE e.recurrence='none' AND e.start_reminder_minutes IN (0,10,30)
      AND e.start_at-e.start_reminder_minutes*60000 BETWEEN ${oldest} AND ${now}
      AND tm.joined_at<=e.start_at-e.start_reminder_minutes*60000
      AND e.created_at<=e.start_at-e.start_reminder_minutes*60000
      AND e.updated_at<=e.start_at-e.start_reminder_minutes*60000
      AND u.suspended_at IS NULL ${userFilter}
    ON CONFLICT DO NOTHING
  `);
  await db.execute(sql`
    INSERT INTO ${notifications} (id,event_id,team_id,user_id,kind,title,body,due_at,created_at,push_attempts)
    SELECT gen_random_uuid()::text,e.id,e.team_id,tm.user_id,'END',
      e.title,'일정이 종료되었습니다.',e.end_at,${now},0
    FROM ${calendarEvents} e
    JOIN ${teamMembers} tm ON tm.team_id=e.team_id
    JOIN ${users} u ON u.id=tm.user_id
    WHERE e.recurrence='none' AND e.notify_at_end=TRUE AND e.end_at BETWEEN ${oldest} AND ${now}
      AND tm.joined_at<=e.end_at
      AND e.created_at<=e.end_at
      AND e.updated_at<=e.end_at
      AND u.suspended_at IS NULL ${userFilter}
    ON CONFLICT DO NOTHING
  `);
  await materializeRecurringNotifications(now, oldest, userId, db);
}

const MAX_REMINDER_LEAD_MS = 30 * 60_000;

/**
 * Repeating events have one row per series, so their reminders cannot be selected in SQL.
 * Each occurrence's due time becomes its own row; the unique index on
 * (event, user, kind, due) keeps repeated runs and concurrent requests idempotent.
 */
async function materializeRecurringNotifications(now: number, oldest: number, userId: string | undefined, db: Database) {
  const rows = await db.select({ event: calendarEvents, memberId: teamMembers.userId, joinedAt: teamMembers.joinedAt })
    .from(calendarEvents)
    .innerJoin(teamMembers, eq(teamMembers.teamId, calendarEvents.teamId))
    .innerJoin(users, eq(users.id, teamMembers.userId))
    .where(and(
      ne(calendarEvents.recurrence, "none"),
      or(isNotNull(calendarEvents.startReminderMinutes), eq(calendarEvents.notifyAtEnd, true)),
      lte(calendarEvents.startAt, now + MAX_REMINDER_LEAD_MS),
      isNull(users.suspendedAt),
      userId ? eq(teamMembers.userId, userId) : undefined,
    ));
  const values: (typeof notifications.$inferInsert)[] = [];
  for (const { event, memberId, joinedAt } of rows) {
    const duration = event.endAt - event.startAt;
    const occurrences = expandOccurrences(event, oldest - duration, now + MAX_REMINDER_LEAD_MS + 1);
    const eligible = (dueAt: number) => dueAt >= oldest && dueAt <= now &&
      joinedAt <= dueAt && event.createdAt <= dueAt && event.updatedAt <= dueAt;
    for (const occurrence of occurrences) {
      const minutes = event.startReminderMinutes;
      if (minutes === 0 || minutes === 10 || minutes === 30) {
        const dueAt = occurrence.startAt - minutes * 60_000;
        if (eligible(dueAt)) values.push({ id: crypto.randomUUID(), eventId: event.id, teamId: event.teamId, userId: memberId,
          kind: "START", title: event.title, body: "일정이 곧 시작됩니다.", dueAt, createdAt: now, pushAttempts: 0 });
      }
      if (event.notifyAtEnd && eligible(occurrence.endAt)) {
        values.push({ id: crypto.randomUUID(), eventId: event.id, teamId: event.teamId, userId: memberId,
          kind: "END", title: event.title, body: "일정이 종료되었습니다.", dueAt: occurrence.endAt, createdAt: now, pushAttempts: 0 });
      }
    }
  }
  for (let index = 0; index < values.length; index += 500) {
    await db.insert(notifications).values(values.slice(index, index + 500)).onConflictDoNothing();
  }
}

export async function listMyNotifications(user: User) {
  await materializeDueNotifications(Date.now(), user.id);
  const db = getDb();
  const membership = and(eq(teamMembers.teamId, notifications.teamId), eq(teamMembers.userId, user.id));
  const rows = await db.select({ notification: notifications }).from(notifications)
    .innerJoin(teamMembers, membership)
    .where(eq(notifications.userId, user.id))
    .orderBy(desc(notifications.dueAt), desc(notifications.id)).limit(50);
  const [unread] = await db.select({ value: count() }).from(notifications)
    .innerJoin(teamMembers, membership)
    .where(and(eq(notifications.userId, user.id), isNull(notifications.readAt)));
  return { notifications: rows.map(row => serialize(row.notification)), unreadCount: unread?.value ?? 0 };
}

export async function markMyNotificationRead(user: User, id: string) {
  if (!/^[a-f0-9-]{32,36}$/.test(id)) throw new HttpError(404, "알림을 찾을 수 없습니다.");
  const [row] = await getDb().select({ notification: notifications }).from(notifications)
    .innerJoin(teamMembers, and(eq(teamMembers.teamId, notifications.teamId), eq(teamMembers.userId, user.id)))
    .where(and(eq(notifications.id, id), eq(notifications.userId, user.id))).limit(1);
  if (!row) throw new HttpError(404, "알림을 찾을 수 없습니다.");
  const readAt = row.notification.readAt ?? Date.now();
  if (row.notification.readAt === null) {
    await getDb().update(notifications).set({ readAt })
      .where(and(eq(notifications.id, id), eq(notifications.userId, user.id), isNull(notifications.readAt)));
  }
  return { ...serialize(row.notification), readAt: new Date(readAt).toISOString() };
}

const subscriptionSchema = z.object({
  endpoint: z.string().url().max(2048),
  expirationTime: z.number().int().nonnegative().nullable().optional(),
  keys: z.object({
    p256dh: z.string().regex(/^[A-Za-z0-9_-]{86,88}$/),
    auth: z.string().regex(/^[A-Za-z0-9_-]{21,24}$/),
  }).strict(),
}).strict();

function validEndpoint(endpoint: string): boolean {
  let url: URL;
  try { url = new URL(endpoint); } catch { return false; }
  const hostname = url.hostname.toLowerCase();
  const trusted = hostname === "fcm.googleapis.com" ||
    hostname === "updates.push.services.mozilla.com" ||
    hostname === "web.push.apple.com" || hostname.endsWith(".push.apple.com") ||
    hostname === "notify.windows.com" || hostname.endsWith(".notify.windows.com");
  return url.protocol === "https:" && (!url.port || url.port === "443") &&
    !url.username && !url.password && !url.hash && trusted;
}

function decodedKeyLength(encoded: string): number {
  try { return atob(encoded.replace(/-/g, "+").replace(/_/g, "/").padEnd(Math.ceil(encoded.length / 4) * 4, "=")).length; }
  catch { return 0; }
}

export function parsePushSubscription(input: unknown) {
  const parsed = subscriptionSchema.safeParse(input);
  if (!parsed.success || !validEndpoint(parsed.data.endpoint) ||
      decodedKeyLength(parsed.data.keys.p256dh) !== 65 || decodedKeyLength(parsed.data.keys.auth) !== 16 ||
      (parsed.data.expirationTime !== undefined && parsed.data.expirationTime !== null && parsed.data.expirationTime <= Date.now())) {
    throw new HttpError(400, "유효하지 않은 푸시 구독 정보입니다.");
  }
  return parsed.data;
}

export async function savePushSubscription(user: User, input: unknown) {
  if (!pushConfig().available) throw new HttpError(503, "푸시 알림 서비스 준비 중입니다.");
  const value = parsePushSubscription(input);
  const now = Date.now();
  const saved = await getDb().insert(pushSubscriptions).values({
    id: crypto.randomUUID(), userId: user.id, endpoint: value.endpoint,
    p256dh: value.keys.p256dh, auth: value.keys.auth,
    expirationTime: value.expirationTime ?? null, createdAt: now, updatedAt: now,
  }).onConflictDoUpdate({ target: pushSubscriptions.endpoint, setWhere: eq(pushSubscriptions.userId, user.id), set: {
    userId: user.id, p256dh: value.keys.p256dh, auth: value.keys.auth,
    expirationTime: value.expirationTime ?? null, updatedAt: now,
  } }).returning({ id: pushSubscriptions.id });
  if (!saved.length) throw new HttpError(409, "다른 계정에 연결된 브라우저 알림입니다. 브라우저 알림을 껐다가 다시 켜주세요.");
}

export async function removePushSubscription(user: User, input: unknown) {
  const parsed = z.object({ endpoint: z.string().url().max(2048) }).strict().safeParse(input);
  if (!parsed.success) throw new HttpError(400, "푸시 구독 주소를 확인해주세요.");
  await getDb().delete(pushSubscriptions)
    .where(and(eq(pushSubscriptions.userId, user.id), eq(pushSubscriptions.endpoint, parsed.data.endpoint)));
}

function notificationUrl(row: Notification): string {
  const team = `teamId=${encodeURIComponent(row.teamId)}`;
  if (row.eventId) return `/?${team}&eventId=${encodeURIComponent(row.eventId)}`;
  if (row.photoId) return `/?${team}&photoId=${encodeURIComponent(row.photoId)}`;
  return `/?${team}`;
}

async function deliverNotification(row: Notification, subscriptions: PushSubscription[], db: Database, settings: ReturnType<typeof vapid>) {
  if (!settings.deliveryEnabled || !settings.subject || !settings.publicKey || !settings.privateKey) return;
  let retryableFailure = false;
  for (const sub of subscriptions) {
    try {
      if (!validEndpoint(sub.endpoint) || (sub.expirationTime !== null && sub.expirationTime <= Date.now())) {
        await db.delete(pushSubscriptions).where(eq(pushSubscriptions.id, sub.id));
        continue;
      }
      const payload = await buildPushPayload({
        data: JSON.stringify({ notificationId: row.id, eventId: row.eventId, photoId: row.photoId, teamId: row.teamId,
          title: row.title, body: row.body, url: notificationUrl(row) }),
        options: { ttl: 3600 },
      }, { endpoint: sub.endpoint, expirationTime: sub.expirationTime, keys: { p256dh: sub.p256dh, auth: sub.auth } }, {
        subject: settings.subject, publicKey: settings.publicKey, privateKey: settings.privateKey,
      });
      const response = await fetch(sub.endpoint, { ...payload, signal: AbortSignal.timeout(8000) });
      if (response.status === 404 || response.status === 410) {
        await db.delete(pushSubscriptions).where(eq(pushSubscriptions.id, sub.id));
      } else if (!response.ok) retryableFailure ||= response.status === 429 || response.status >= 500;
    } catch (error) {
      retryableFailure = true;
      console.error("Push delivery failed", error instanceof Error ? error.message : "unknown error");
    }
  }
  if (!retryableFailure) await db.update(notifications).set({ pushSentAt: Date.now() }).where(eq(notifications.id, row.id));
}

/** Remove only unsent reminders when an event's time or reminder choice changes. */
export async function clearFutureEventNotifications(eventId: string): Promise<void> {
  await getDb().delete(notifications)
    .where(and(eq(notifications.eventId, eventId), gt(notifications.dueAt, Date.now())));
}

/**
 * The scheduled route (`app/api/internal/reminders`) materializes reminders for all
 * current members, then delivers pending pushes.
 */
export async function runDueReminders(now = Date.now(), db: Database = getDb(), settings: ReturnType<typeof vapid> = vapid()): Promise<{ pushEnabled: boolean; processed: number }> {
  await materializeDueNotifications(now, undefined, db);
  if (!settings.deliveryEnabled || !settings.subject || !settings.publicKey || !settings.privateKey) {
    return { pushEnabled: false, processed: 0 };
  }
  let processed = 0;
  const pending = await db.select({ notification: notifications }).from(notifications)
    .innerJoin(teamMembers, and(eq(teamMembers.teamId, notifications.teamId), eq(teamMembers.userId, notifications.userId)))
    .innerJoin(users, eq(users.id, notifications.userId))
    .where(and(isNull(notifications.pushSentAt), lt(notifications.pushAttempts, MAX_PUSH_ATTEMPTS),
      isNull(users.suspendedAt), lte(teamMembers.joinedAt, notifications.dueAt),
      sql`${notifications.dueAt} BETWEEN ${now - PUSH_LOOKBACK_MS} AND ${now}`))
    .orderBy(notifications.dueAt).limit(100);
  for (const { notification } of pending) {
    const [claimed] = await db.update(notifications)
      .set({ pushAttempts: notification.pushAttempts + 1 })
      .where(and(eq(notifications.id, notification.id), isNull(notifications.pushSentAt),
        eq(notifications.pushAttempts, notification.pushAttempts)))
      .returning({ id: notifications.id });
    if (!claimed) continue;
    const subscriptions = await db.select().from(pushSubscriptions)
      .where(eq(pushSubscriptions.userId, notification.userId));
    await deliverNotification(notification, subscriptions, db, settings);
    processed++;
  }
  return { pushEnabled: true, processed };
}
