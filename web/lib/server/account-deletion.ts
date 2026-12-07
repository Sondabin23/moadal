import { and, eq } from "drizzle-orm";
import { getDb } from "@/db";
import { calendarEvents, comments, loginAttempts, photos, teamMembers, teams, users } from "@/db/schema";
import type { User } from "./auth";
import { HttpError } from "./http";
import { imageStorage } from "./storage";
import { makeInviteCode } from "./team-service";

async function deletePhotoBatch(keys: string[]): Promise<void> {
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      await imageStorage.deleteMany(keys);
      return;
    } catch (error) {
      if (attempt === 2) throw error;
      await new Promise(resolve => setTimeout(resolve, 200 * (attempt + 1)));
    }
  }
}

/** Remove a member's account and authored team content in one database transaction. */
export async function deleteAccount(user: User): Promise<void> {
  const db = getDb();
  const deletedPhotos = await db.transaction(async (tx) => {
    const [current] = await tx.select().from(users).where(eq(users.id, user.id)).for("update");
    if (!current || current.passwordHash !== user.passwordHash) {
      throw new HttpError(409, "계정 정보가 변경됐습니다. 다시 로그인해주세요.");
    }
    if (current.isAdmin) throw new HttpError(403, "관리자 계정은 직접 탈퇴할 수 없습니다.");

    const ownedTeams = await tx.select({ id: teams.id }).from(teams)
      .where(eq(teams.ownerId, user.id)).limit(1);
    if (ownedTeams.length) {
      throw new HttpError(409, "소유한 팀이 있습니다. 팀 관리에서 팀을 먼저 삭제한 뒤 탈퇴해주세요.");
    }

    const memberships = await tx.select({ teamId: teamMembers.teamId, canInvite: teamMembers.canInvite })
      .from(teamMembers).where(eq(teamMembers.userId, user.id)).for("update");
    for (const membership of memberships) {
      if (!membership.canInvite) continue;
      // Codes shared by a former inviter must stop working when their access ends.
      await tx.update(teams).set({ inviteCode: makeInviteCode() })
        .where(eq(teams.id, membership.teamId));
    }

    const photoPaths = await tx.select({ filePath: photos.filePath, thumbnailPath: photos.thumbnailPath })
      .from(photos).where(eq(photos.userId, user.id));
    await tx.delete(comments).where(eq(comments.userId, user.id));
    await tx.delete(photos).where(eq(photos.userId, user.id));
    await tx.delete(calendarEvents).where(eq(calendarEvents.userId, user.id));
    await tx.delete(loginAttempts).where(eq(loginAttempts.accountUserId, user.id));
    const removed = await tx.delete(users)
      .where(and(eq(users.id, user.id), eq(users.passwordHash, user.passwordHash)))
      .returning({ id: users.id });
    if (!removed.length) throw new HttpError(409, "계정 정보가 변경됐습니다. 다시 로그인해주세요.");
    return photoPaths;
  });

  // Database rows disappear first, so a storage failure cannot leave a visible broken photo.
  const paths = [...new Set(deletedPhotos.flatMap(({ filePath, thumbnailPath }) => [filePath, thumbnailPath]))];
  const batches = Array.from({ length: Math.ceil(paths.length / 1000) }, (_, index) => paths.slice(index * 1000, (index + 1) * 1000));
  const cleanup = await Promise.allSettled(batches.map(deletePhotoBatch));
  for (let index = 0; index < cleanup.length; index++) {
    if (cleanup[index].status === "rejected") console.error("Account photo cleanup failed", { batch: index, count: batches[index].length });
  }
}
