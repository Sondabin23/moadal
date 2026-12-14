import { and, eq } from "drizzle-orm";
import { z } from "zod";
import { getDb } from "@/db";
import { photos, teamMembers, teams } from "@/db/schema";
import type { User } from "./auth";
import { HttpError } from "./http";
import { purgeStoredObjects, queueStorageDeletion } from "./storage-cleanup";
import {
  countTeamMembers, findMembership, findTeamByCode, findTeamById,
  listTeamMembers, listUserTeams,
} from "./team-repository";

type Team = typeof teams.$inferSelect;
type Membership = typeof teamMembers.$inferSelect;

export function makeInviteCode(): string {
  const letters = "ABCDEFGHJKLMNPQRSTUVWXYZ";
  const digits = "23456789";
  const alphabet = letters + digits;
  const bytes = crypto.getRandomValues(new Uint8Array(15));
  const characters = [letters[bytes[0] % letters.length], digits[bytes[1] % digits.length]];
  for (let i = 2; i < 8; i++) characters.push(alphabet[bytes[i] % alphabet.length]);
  for (let i = characters.length - 1; i > 0; i--) {
    const other = bytes[8 + i - 1] % (i + 1);
    [characters[i], characters[other]] = [characters[other], characters[i]];
  }
  return characters.join("");
}

export function parseTeamName(input: unknown): string {
  const parsed = z.object({ name: z.string().trim().min(1).max(60) }).safeParse(input);
  if (!parsed.success) throw new HttpError(400, "팀 이름은 1~60자로 입력해주세요.");
  return parsed.data.name;
}

export function parseInviteCode(input: unknown): string {
  const parsed = z.object({ code: z.string().trim().toUpperCase().regex(/^[A-Z0-9]{6,12}$/) }).safeParse(input);
  if (!parsed.success) throw new HttpError(400, "초대 코드를 확인해주세요.");
  return parsed.data.code;
}

export function publicTeam(team: Team, membership: Membership, memberCount?: number) {
  const canInvite = membership.role === "OWNER" || membership.canInvite;
  return {
    id: team.id,
    name: team.name,
    inviteCode: canInvite && team.inviteCodeActive ? team.inviteCode : null,
    canInvite,
    teamNickname: membership.teamNickname,
    isDefault: membership.isDefault,
    ownerId: team.ownerId,
    role: membership.role,
    createdAt: new Date(team.createdAt).toISOString(),
    ...(memberCount === undefined ? {} : { memberCount }),
  };
}

export async function getUserTeams(user: User) {
  const rows = await listUserTeams(user.id);
  return Promise.all(rows.map(async ({ team, membership }) =>
    publicTeam(team, membership, await countTeamMembers(team.id))));
}

export async function getUserTeam(user: User, teamId: string) {
  const membership = await findMembership(teamId, user.id);
  if (!membership) throw new HttpError(403, "접근 권한이 없습니다.");
  const team = await findTeamById(teamId);
  if (!team) throw new HttpError(404, "팀을 찾을 수 없습니다.");
  return publicTeam(team, membership, await countTeamMembers(teamId));
}

// TEAM-01..03: the two inserts run in one transaction.
export async function createTeam(user: User, name: string) {
  const db = getDb();
  for (let attempt = 0; attempt < 5; attempt++) {
    const now = Date.now();
    const team: Team = {
      id: crypto.randomUUID(),
      name,
      inviteCode: makeInviteCode(),
      inviteCodeActive: true,
      ownerId: user.id,
      createdAt: now,
    };
    const membership: Membership = {
      id: crypto.randomUUID(),
      teamId: team.id,
      userId: user.id,
      role: "OWNER",
      canInvite: true,
      teamNickname: null,
      isDefault: false,
      joinedAt: now,
    };
    try {
      await db.transaction(async (tx) => {
        await tx.insert(teams).values(team);
        await tx.insert(teamMembers).values(membership);
      });
      return publicTeam(team, membership, 1);
    } catch (error) {
      if (await findTeamByCode(team.inviteCode)) continue;
      throw error;
    }
  }
  throw new HttpError(503, "초대 코드를 생성하지 못했습니다. 다시 시도해주세요.");
}

/** Rotating the one stored code invalidates every previously shared code immediately. */
export async function regenerateInviteCode(user: User, teamId: string) {
  const team = await findTeamById(teamId);
  const membership = await findMembership(teamId, user.id);
  if (!team || team.ownerId !== user.id || membership?.role !== "OWNER") {
    throw new HttpError(403, "팀 소유자만 초대 코드를 재발급할 수 있습니다.");
  }
  const memberCount = await countTeamMembers(teamId);

  for (let attempt = 0; attempt < 5; attempt++) {
    const code = makeInviteCode();
    if (code === team.inviteCode) continue;
    let updated: Team | undefined;
    try {
      // Compare-and-swap prevents a concurrent request from overwriting a newer code.
      [updated] = await getDb().update(teams).set({ inviteCode: code, inviteCodeActive: true })
        .where(and(eq(teams.id, teamId), eq(teams.ownerId, user.id), eq(teams.inviteCode, team.inviteCode)))
        .returning();
    } catch (error) {
      // The unique index rejects a collision with another team's code. Retry only that case.
      if (await findTeamByCode(code)) continue;
      throw error;
    }
    if (!updated) throw new HttpError(409, "초대 코드가 이미 변경됐습니다. 팀 화면을 새로고침해주세요.");
    return publicTeam(updated, membership, memberCount);
  }
  throw new HttpError(503, "초대 코드를 재발급하지 못했습니다. 다시 시도해주세요.");
}

export async function previewInvite(code: string) {
  const team = await findTeamByCode(code);
  if (!team?.inviteCodeActive) throw new HttpError(404, "유효하지 않은 초대 코드입니다.");
  return { name: team.name, memberCount: await countTeamMembers(team.id) };
}

export async function getMembers(teamId: string) {
  const rows = await listTeamMembers(teamId);
  return rows.map(({ membership, user }) => ({
    id: membership.id,
    userId: user.id,
    nickname: membership.teamNickname ?? user.nickname,
    teamNickname: membership.teamNickname,
    role: membership.role,
    canInvite: membership.role === "OWNER" || membership.canInvite,
    joinedAt: new Date(membership.joinedAt).toISOString(),
  }));
}

/**
 * Marks one team as the one opened first after login, or clears the choice with null.
 * The flag lives on the membership, so leaving the team also drops it.
 */
export async function setDefaultTeam(user: User, input: unknown): Promise<string | null> {
  const parsed = z.object({ teamId: z.union([z.string().min(1).max(80), z.null()]) }).strict().safeParse(input);
  if (!parsed.success) throw new HttpError(400, "기본 팀을 확인해주세요.");
  const teamId = parsed.data.teamId;
  if (teamId && !(await findMembership(teamId, user.id))) throw new HttpError(403, "참여 중인 팀만 기본 팀으로 지정할 수 있습니다.");
  await getDb().transaction(async (tx) => {
    await tx.update(teamMembers).set({ isDefault: false })
      .where(and(eq(teamMembers.userId, user.id), eq(teamMembers.isDefault, true)));
    if (!teamId) return;
    const [updated] = await tx.update(teamMembers).set({ isDefault: true })
      .where(and(eq(teamMembers.userId, user.id), eq(teamMembers.teamId, teamId)))
      .returning({ id: teamMembers.id });
    if (!updated) throw new HttpError(403, "참여 중인 팀만 기본 팀으로 지정할 수 있습니다.");
  });
  return teamId;
}

/** Each member can choose a display name that applies only inside this team. */
export async function updateMyTeamNickname(user: User, teamId: string, input: unknown) {
  const parsed = z.object({
    nickname: z.union([z.string().trim().min(1).max(30), z.null()]),
  }).strict().safeParse(input);
  if (!parsed.success) throw new HttpError(400, "팀 닉네임은 1~30자로 입력하거나 기본 닉네임으로 되돌려주세요.");
  const membership = await findMembership(teamId, user.id);
  if (!membership) throw new HttpError(403, "접근 권한이 없습니다.");
  const [updated] = await getDb().update(teamMembers)
    .set({ teamNickname: parsed.data.nickname })
    .where(and(eq(teamMembers.id, membership.id), eq(teamMembers.teamId, teamId), eq(teamMembers.userId, user.id)))
    .returning();
  if (!updated) throw new HttpError(409, "팀 정보가 변경됐습니다. 다시 시도해주세요.");
  const team = await findTeamById(teamId);
  if (!team) throw new HttpError(404, "팀을 찾을 수 없습니다.");
  return publicTeam(team, updated, await countTeamMembers(teamId));
}

/** Only the owner can delegate invitation sharing. Revocation invalidates all old copies. */
export async function setInvitePermission(owner: User, teamId: string, targetUserId: string, canInvite: boolean) {
  const team = await findTeamById(teamId);
  const ownerMembership = await findMembership(teamId, owner.id);
  if (!team || team.ownerId !== owner.id || ownerMembership?.role !== "OWNER") {
    throw new HttpError(403, "팀 소유자만 초대 권한을 변경할 수 있습니다.");
  }
  if (targetUserId === owner.id) throw new HttpError(400, "팀 소유자의 초대 권한은 변경할 수 없습니다.");
  const target = await findMembership(teamId, targetUserId);
  if (!target || target.role !== "MEMBER") throw new HttpError(404, "팀원을 찾을 수 없습니다.");

  if (target.canInvite !== canInvite) {
    if (canInvite) {
      const [updated] = await getDb().update(teamMembers).set({ canInvite: true })
        .where(and(eq(teamMembers.id, target.id), eq(teamMembers.teamId, teamId), eq(teamMembers.role, "MEMBER")))
        .returning({ id: teamMembers.id });
      if (!updated) throw new HttpError(409, "팀원 정보가 변경됐습니다. 다시 시도해주세요.");
    } else {
      let changed = false;
      for (let attempt = 0; attempt < 5 && !changed; attempt++) {
        const current = await findTeamById(teamId);
        if (!current) throw new HttpError(404, "팀을 찾을 수 없습니다.");
        const code = makeInviteCode();
        if (code === current.inviteCode) continue;
        try {
          // Revocation and code rotation must commit together.
          await getDb().transaction(async (tx) => {
            const memberRows = await tx.update(teamMembers).set({ canInvite: false })
              .where(and(eq(teamMembers.id, target.id), eq(teamMembers.teamId, teamId), eq(teamMembers.role, "MEMBER")))
              .returning({ id: teamMembers.id });
            if (!memberRows.length) throw new HttpError(409, "팀원 정보가 변경됐습니다. 다시 시도해주세요.");
            const teamRows = await tx.update(teams).set({ inviteCode: code })
              .where(and(eq(teams.id, teamId), eq(teams.ownerId, owner.id), eq(teams.inviteCode, current.inviteCode)))
              .returning({ id: teams.id });
            if (!teamRows.length) throw new HttpError(409, "팀 정보가 변경됐습니다. 다시 시도해주세요.");
          });
          changed = true;
        } catch (error) {
          if (await findTeamByCode(code)) continue;
          if (error instanceof HttpError && error.status === 409) continue;
          throw error;
        }
      }
      if (!changed) throw new HttpError(503, "초대 권한을 변경하지 못했습니다. 다시 시도해주세요.");
    }
  }

  const members = await getMembers(teamId);
  const member = members.find(item => item.userId === targetUserId);
  const updatedTeam = await findTeamById(teamId);
  if (!member || !updatedTeam) throw new HttpError(409, "팀 정보가 변경됐습니다. 다시 시도해주세요.");
  return { member, team: publicTeam(updatedTeam, ownerMembership, members.length) };
}

/**
 * TEAM-OWNER: the owner hands the team to another member in one transaction.
 * The team row is locked, so a concurrent delete, leave or second handover waits
 * and then sees the new owner. The former owner stays in the team as a member who
 * may still invite.
 */
export async function transferOwnership(owner: User, teamId: string, targetUserId: string) {
  if (targetUserId === owner.id) throw new HttpError(400, "이미 이 팀의 방장입니다.");
  await getDb().transaction(async (tx) => {
    const [team] = await tx.select().from(teams).where(eq(teams.id, teamId)).for("update");
    if (!team) throw new HttpError(404, "팀을 찾을 수 없습니다.");
    if (team.ownerId !== owner.id) throw new HttpError(403, "방장만 방장을 넘길 수 있습니다.");
    const [target] = await tx.select().from(teamMembers)
      .where(and(eq(teamMembers.teamId, teamId), eq(teamMembers.userId, targetUserId))).for("update");
    if (!target || target.role !== "MEMBER") throw new HttpError(404, "팀원을 찾을 수 없습니다.");
    await tx.update(teams).set({ ownerId: targetUserId }).where(eq(teams.id, teamId));
    await tx.update(teamMembers).set({ role: "OWNER", canInvite: true }).where(eq(teamMembers.id, target.id));
    const demoted = await tx.update(teamMembers).set({ role: "MEMBER", canInvite: true })
      .where(and(eq(teamMembers.teamId, teamId), eq(teamMembers.userId, owner.id), eq(teamMembers.role, "OWNER")))
      .returning({ id: teamMembers.id });
    if (!demoted.length) throw new HttpError(409, "팀 정보가 변경됐습니다. 다시 시도해주세요.");
  });
  const [updatedTeam, membership, members] = await Promise.all([
    findTeamById(teamId), findMembership(teamId, owner.id), getMembers(teamId),
  ]);
  if (!updatedTeam || !membership) throw new HttpError(409, "팀 정보가 변경됐습니다. 다시 시도해주세요.");
  return { team: publicTeam(updatedTeam, membership, members.length), members };
}

export async function leaveTeam(user: User, teamId: string) {
  for (let attempt = 0; attempt < 5; attempt++) {
    const membership = await findMembership(teamId, user.id);
    if (!membership) throw new HttpError(403, "접근 권한이 없습니다.");
    if (membership.role === "OWNER") throw new HttpError(403, "방장은 탈퇴할 수 없습니다. 다른 팀원에게 방장을 넘긴 뒤 탈퇴하거나 팀을 삭제해주세요.");
    if (!membership.canInvite) {
      // If a concurrent OWNER grant changed the flag, retry the rotating path.
      const [removed] = await getDb().delete(teamMembers)
        .where(and(eq(teamMembers.id, membership.id), eq(teamMembers.canInvite, false)))
        .returning({ id: teamMembers.id });
      if (removed) return;
      continue;
    }

    // A former inviter may have copied the code. Invalidate it in the same database
    // transaction that removes their membership, including for inactive teams.
    const team = await findTeamById(teamId);
    if (!team) throw new HttpError(404, "팀을 찾을 수 없습니다.");
    const code = makeInviteCode();
    if (code === team.inviteCode) continue;
    try {
      await getDb().transaction(async (tx) => {
        const removed = await tx.delete(teamMembers)
          .where(and(eq(teamMembers.id, membership.id), eq(teamMembers.teamId, teamId), eq(teamMembers.canInvite, true)))
          .returning({ id: teamMembers.id });
        if (!removed.length) throw new HttpError(409, "팀원 정보가 변경됐습니다.");
        const rotated = await tx.update(teams).set({ inviteCode: code })
          .where(and(eq(teams.id, teamId), eq(teams.inviteCode, team.inviteCode)))
          .returning({ id: teams.id });
        if (!rotated.length) throw new HttpError(409, "팀 정보가 변경됐습니다.");
      });
      return;
    } catch (error) {
      if (await findTeamByCode(code)) continue;
      if (error instanceof HttpError && error.status === 409) continue;
      throw error;
    }
  }
  throw new HttpError(503, "팀을 탈퇴하지 못했습니다. 다시 시도해주세요.");
}

export async function deleteTeam(user: User, teamId: string) {
  const team = await findTeamById(teamId);
  if (!team || team.ownerId !== user.id) throw new HttpError(403, "팀 소유자만 팀을 삭제할 수 있습니다.");
  const deletedPaths = await getDb().transaction(async (tx) => {
    const rows = await tx.select({ filePath: photos.filePath, thumbnailPath: photos.thumbnailPath })
      .from(photos).where(eq(photos.teamId, teamId));
    const paths = rows.flatMap(({ filePath, thumbnailPath }) => [filePath, thumbnailPath]);
    await queueStorageDeletion(tx, paths);
    const deleted = await tx.delete(teams)
      .where(and(eq(teams.id, teamId), eq(teams.ownerId, user.id)))
      .returning({ id: teams.id });
    if (!deleted.length) throw new HttpError(403, "팀 소유자만 팀을 삭제할 수 있습니다.");
    return paths;
  });
  // Queued in the same transaction; the scheduled cleanup retries any failure.
  await purgeStoredObjects(deletedPaths);
}
