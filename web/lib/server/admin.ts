import { count, desc, eq, gt, inArray } from "drizzle-orm";
import { z } from "zod";
import { getDb } from "@/db";
import { adminActions, calendarEvents, comments, loginAttempts, photos, pushSubscriptions, sessions, teamMembers, teams, users } from "@/db/schema";
import { type User } from "./auth";
import { HttpError } from "./http";
import { getStorageByTeam } from "./usage";

export async function getAdminOverview() {
  const db = getDb();
  const [userTotal, teamTotal, eventTotal, photoTotal, commentTotal, userRows, teamRows, actions] = await Promise.all([
    db.select({ value: count() }).from(users),
    db.select({ value: count() }).from(teams),
    db.select({ value: count() }).from(calendarEvents),
    db.select({ value: count() }).from(photos),
    db.select({ value: count() }).from(comments),
    db.select({ id: users.id, username: users.username, email: users.email, nickname: users.nickname,
      isAdmin: users.isAdmin, verificationMethod: users.verificationMethod, createdAt: users.createdAt,
      suspendedAt: users.suspendedAt }).from(users).orderBy(desc(users.createdAt)).limit(200),
    db.select({ id: teams.id, name: teams.name, ownerNickname: users.nickname }).from(teams)
      .leftJoin(users, eq(teams.ownerId, users.id)).orderBy(desc(teams.createdAt)).limit(200),
    db.select({ id: adminActions.id, action: adminActions.action, target: adminActions.target,
      createdAt: adminActions.createdAt }).from(adminActions).orderBy(desc(adminActions.createdAt)).limit(30),
  ]);

  const userIds = userRows.map(row => row.id);
  const teamIds = teamRows.map(row => row.id);
  const [userMemberships, teamMemberships, eventCounts, photoCounts, storage] = await Promise.all([
    userIds.length ? db.select({ id: teamMembers.userId, value: count() }).from(teamMembers)
      .where(inArray(teamMembers.userId, userIds)).groupBy(teamMembers.userId) : [],
    teamIds.length ? db.select({ id: teamMembers.teamId, value: count() }).from(teamMembers)
      .where(inArray(teamMembers.teamId, teamIds)).groupBy(teamMembers.teamId) : [],
    teamIds.length ? db.select({ id: calendarEvents.teamId, value: count() }).from(calendarEvents)
      .where(inArray(calendarEvents.teamId, teamIds)).groupBy(calendarEvents.teamId) : [],
    teamIds.length ? db.select({ id: photos.teamId, value: count() }).from(photos)
      .where(inArray(photos.teamId, teamIds)).groupBy(photos.teamId) : [],
    getStorageByTeam(),
  ]);
  const storageBytes = [...storage.values()].reduce((sum, row) => sum + row.bytes, 0);
  const byId = (rows: { id: string; value: number }[]) => new Map(rows.map(row => [row.id, row.value]));
  const usersTeams = byId(userMemberships);
  const members = byId(teamMemberships);
  const events = byId(eventCounts);
  const teamPhotos = byId(photoCounts);

  return {
    stats: { users: userTotal[0]?.value ?? 0, teams: teamTotal[0]?.value ?? 0,
      events: eventTotal[0]?.value ?? 0, photos: photoTotal[0]?.value ?? 0,
      comments: commentTotal[0]?.value ?? 0, storageBytes },
    users: userRows.map(row => ({ ...row,
      email: row.email.endsWith("@internal.moadal") ? "" : row.email,
      createdAt: new Date(row.createdAt).toISOString(),
      suspendedAt: row.suspendedAt === null ? null : new Date(row.suspendedAt).toISOString(),
      teamCount: usersTeams.get(row.id) ?? 0,
    })),
    teams: teamRows.map(row => ({ id: row.id, name: row.name,
      ownerNickname: row.ownerNickname ?? "알 수 없음", memberCount: members.get(row.id) ?? 0,
      eventCount: events.get(row.id) ?? 0, photoCount: teamPhotos.get(row.id) ?? 0,
      storageBytes: storage.get(row.id)?.bytes ?? 0 }))
      .sort((a, b) => b.storageBytes - a.storageBytes),
    recentActions: actions.map(row => ({ ...row, createdAt: new Date(row.createdAt).toISOString() })),
  };
}

/** Only active blocks are shown; raw keys and client addresses never leave the server. */
export async function getActiveLoginLockouts() {
  const now = Date.now();
  const rows = await getDb().select({
    scope: loginAttempts.scope,
    failures: loginAttempts.failures,
    blockedUntil: loginAttempts.blockedUntil,
    nickname: users.nickname,
    username: users.username,
    email: users.email,
  }).from(loginAttempts)
    .leftJoin(users, eq(loginAttempts.accountUserId, users.id))
    .where(gt(loginAttempts.blockedUntil, now))
    .orderBy(desc(loginAttempts.blockedUntil))
    .limit(101);
  return {
    lockouts: rows.slice(0, 100).map((row, index) => {
      const identifier = row.username || (row.email && !row.email.endsWith("@internal.moadal") ? row.email : null);
      return {
        id: String(index),
        scope: row.scope,
        accountLabel: row.nickname ? `${row.nickname}${identifier ? ` (${identifier})` : ""}` : null,
        failures: row.failures,
        blockedUntil: row.blockedUntil,
        remainingSeconds: Math.max(0, Math.ceil((row.blockedUntil - now) / 1000)),
      };
    }),
    hasMore: rows.length > 100,
  };
}

const statusSchema = z.object({ suspended: z.boolean() }).strict();

export function parseUserStatus(input: unknown): boolean {
  const parsed = statusSchema.safeParse(input);
  if (!parsed.success) throw new HttpError(400, "계정 상태를 확인해주세요.");
  return parsed.data.suspended;
}

export async function changeUserStatus(actor: User, userId: string, suspended: boolean): Promise<void> {
  if (!userId || userId.length > 80) throw new HttpError(404, "사용자를 찾을 수 없습니다.");
  const db = getDb();
  const [target] = await db.select({ id: users.id, username: users.username, nickname: users.nickname,
    isAdmin: users.isAdmin, suspendedAt: users.suspendedAt }).from(users).where(eq(users.id, userId)).limit(1);
  if (!target) throw new HttpError(404, "사용자를 찾을 수 없습니다.");
  if (target.isAdmin || target.id === actor.id) throw new HttpError(403, "관리자 계정 상태는 변경할 수 없습니다.");
  if ((target.suspendedAt !== null) === suspended) return;
  await db.transaction(async (tx) => {
    await tx.update(users).set({ suspendedAt: suspended ? Date.now() : null }).where(eq(users.id, target.id));
    await tx.delete(sessions).where(eq(sessions.userId, target.id));
    await tx.delete(pushSubscriptions).where(eq(pushSubscriptions.userId, target.id));
    await tx.insert(adminActions).values({ id: crypto.randomUUID(), actorId: actor.id,
      action: suspended ? "계정 정지" : "계정 복구", target: target.username ?? target.nickname,
      createdAt: Date.now() });
  });
}
