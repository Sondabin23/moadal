import { and, eq } from "drizzle-orm";
import { getDb } from "@/db";
import { calendarEvents, comments, loginAttempts, photos, teamMembers, teams, users } from "@/db/schema";
import type { User } from "./auth";
import { HttpError } from "./http";
import { purgeStoredObjects, queueStorageDeletion } from "./storage-cleanup";
import { makeInviteCode } from "./team-service";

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
      throw new HttpError(409, "소유한 팀이 있습니다. 팀 관리에서 방장을 다른 팀원에게 넘기거나 팀을 삭제한 뒤 탈퇴해주세요.");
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
    const paths = photoPaths.flatMap(({ filePath, thumbnailPath }) => [filePath, thumbnailPath]);
    await queueStorageDeletion(tx, paths);
    await tx.delete(comments).where(eq(comments.userId, user.id));
    await tx.delete(photos).where(eq(photos.userId, user.id));
    await tx.delete(calendarEvents).where(eq(calendarEvents.userId, user.id));
    await tx.delete(loginAttempts).where(eq(loginAttempts.accountUserId, user.id));
    const removed = await tx.delete(users)
      .where(and(eq(users.id, user.id), eq(users.passwordHash, user.passwordHash)))
      .returning({ id: users.id });
    if (!removed.length) throw new HttpError(409, "계정 정보가 변경됐습니다. 다시 로그인해주세요.");
    return paths;
  });

  // Rows are gone and the objects are queued, so a Storage failure here is retried
  // by the scheduled cleanup instead of leaving orphaned files.
  await purgeStoredObjects(deletedPhotos);
}
