import { and, count, desc, eq, sql } from "drizzle-orm";
import { getDb } from "@/db";
import { photos, teamMembers, users } from "@/db/schema";

/** Stored original bytes per team member; thumbnails are not recorded and not included. */
export async function getTeamUsage(teamId: string) {
  const db = getDb();
  const bytes = sql<number>`coalesce(sum(${photos.fileSize}), 0)::bigint`;
  const [[total], members] = await Promise.all([
    db.select({ photoCount: count(), bytes }).from(photos).where(eq(photos.teamId, teamId)),
    db.select({
      userId: photos.userId,
      nickname: sql<string>`coalesce(${teamMembers.teamNickname}, ${users.nickname})`,
      isMember: sql<boolean>`${teamMembers.id} IS NOT NULL`,
      photoCount: count(),
      bytes,
    }).from(photos)
      .innerJoin(users, eq(users.id, photos.userId))
      .leftJoin(teamMembers, and(eq(teamMembers.teamId, photos.teamId), eq(teamMembers.userId, photos.userId)))
      .where(eq(photos.teamId, teamId))
      .groupBy(photos.userId, teamMembers.id, teamMembers.teamNickname, users.nickname)
      .orderBy(desc(bytes)),
  ]);
  return {
    photoCount: total?.photoCount ?? 0,
    bytes: Number(total?.bytes ?? 0),
    members: members.map(row => ({ userId: row.userId, nickname: row.nickname, isMember: Boolean(row.isMember),
      photoCount: row.photoCount, bytes: Number(row.bytes) })),
  };
}

/** Every team's photo count and bytes, largest first, for the admin dashboard. */
export async function getStorageByTeam() {
  const rows = await getDb().select({
    teamId: photos.teamId,
    photoCount: count(),
    bytes: sql<number>`coalesce(sum(${photos.fileSize}), 0)::bigint`,
  }).from(photos).groupBy(photos.teamId);
  return new Map(rows.map(row => [row.teamId, { photoCount: row.photoCount, bytes: Number(row.bytes) }]));
}
