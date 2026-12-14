import { and, desc, eq, ne, sql } from "drizzle-orm";
import { z } from "zod";
import { getDb } from "@/db";
import { teamJoinRequests, teamMembers, teams, users } from "@/db/schema";
import type { User } from "./auth";
import { HttpError } from "./http";
import { findMembership, findTeamByCode, findTeamById } from "./team-repository";

type JoinRequest = typeof teamJoinRequests.$inferSelect;

function publicRequest(request: JoinRequest, teamName: string) {
  return {
    id: request.id,
    teamId: request.teamId,
    teamName,
    status: request.status,
    createdAt: new Date(request.requestedAt).toISOString(),
  };
}

async function requireOwner(user: User, teamId: string) {
  const [team, membership] = await Promise.all([
    findTeamById(teamId), findMembership(teamId, user.id),
  ]);
  if (!team || team.ownerId !== user.id || membership?.role !== "OWNER") {
    throw new HttpError(403, "팀 소유자만 가입 요청을 관리할 수 있습니다.");
  }
  return team;
}

/** A valid, active code creates only a request. Membership remains absent until approval. */
export async function requestJoinTeam(user: User, code: string) {
  const team = await findTeamByCode(code);
  if (!team?.inviteCodeActive) throw new HttpError(404, "유효하지 않은 초대 코드입니다.");
  if (await findMembership(team.id, user.id)) throw new HttpError(409, "이미 참여 중인 팀입니다.");

  const db = getDb();
  const now = Date.now();
  const requestId = crypto.randomUUID();
  // Recheck the current active code and membership inside the INSERT statement.
  // A rotated code cannot be used after the lookup above, even with concurrent requests.
  const [request] = await db.insert(teamJoinRequests).select(
    db.select({
      id: sql<string>`${requestId}`.as("id"),
      teamId: teams.id,
      userId: sql<string>`${user.id}`.as("user_id"),
      status: sql<"PENDING">`'PENDING'`.as("status"),
      requestedAt: sql<number>`${now}`.as("requested_at"),
      reviewedAt: sql<null>`NULL`.as("reviewed_at"),
      reviewedBy: sql<null>`NULL`.as("reviewed_by"),
    }).from(teams).where(and(
      eq(teams.id, team.id), eq(teams.inviteCode, code), eq(teams.inviteCodeActive, true),
      sql`NOT EXISTS (SELECT 1 FROM ${teamMembers} WHERE ${teamMembers.teamId} = ${teams.id} AND ${teamMembers.userId} = ${user.id})`,
    ))
  ).onConflictDoUpdate({
    target: [teamJoinRequests.teamId, teamJoinRequests.userId],
    set: { id: requestId, status: "PENDING", requestedAt: now, reviewedAt: null, reviewedBy: null },
    setWhere: ne(teamJoinRequests.status, "PENDING"),
  }).returning();

  if (!request) {
    if (await findMembership(team.id, user.id)) throw new HttpError(409, "이미 참여 중인 팀입니다.");
    const latest = await findTeamByCode(code);
    if (!latest?.inviteCodeActive) throw new HttpError(404, "유효하지 않은 초대 코드입니다.");
    throw new HttpError(409, "이미 가입 승인을 기다리고 있습니다.");
  }
  return publicRequest(request, team.name);
}

export async function listMyJoinRequests(user: User) {
  const rows = await getDb().select({ request: teamJoinRequests, teamName: teams.name })
    .from(teamJoinRequests)
    .innerJoin(teams, eq(teams.id, teamJoinRequests.teamId))
    .where(and(eq(teamJoinRequests.userId, user.id), ne(teamJoinRequests.status, "APPROVED")))
    .orderBy(desc(teamJoinRequests.requestedAt));
  return rows.map(({ request, teamName }) => publicRequest(request, teamName));
}

export async function listPendingJoinRequests(owner: User, teamId: string) {
  await requireOwner(owner, teamId);
  const rows = await getDb().select({ request: teamJoinRequests, nickname: users.nickname })
    .from(teamJoinRequests)
    .innerJoin(users, eq(users.id, teamJoinRequests.userId))
    .where(and(eq(teamJoinRequests.teamId, teamId), eq(teamJoinRequests.status, "PENDING")))
    .orderBy(teamJoinRequests.requestedAt);
  return rows.map(({ request, nickname }) => ({
    id: request.id,
    userId: request.userId,
    nickname,
    createdAt: new Date(request.requestedAt).toISOString(),
  }));
}

export async function decideJoinRequest(owner: User, teamId: string, rawRequestId: string, decision: "approve" | "reject") {
  const requestId = z.string().uuid().safeParse(rawRequestId);
  if (!requestId.success) throw new HttpError(404, "가입 요청을 찾을 수 없습니다.");
  await requireOwner(owner, teamId);
  const db = getDb();
  const now = Date.now();

  if (decision === "reject") {
    const [updated] = await db.update(teamJoinRequests)
      .set({ status: "REJECTED", reviewedAt: now, reviewedBy: owner.id })
      .where(and(
        eq(teamJoinRequests.id, requestId.data), eq(teamJoinRequests.teamId, teamId),
        eq(teamJoinRequests.status, "PENDING"),
        sql`EXISTS (SELECT 1 FROM ${teams} WHERE ${teams.id} = ${teamId} AND ${teams.ownerId} = ${owner.id})`,
      )).returning({ id: teamJoinRequests.id });
    if (!updated) throw new HttpError(409, "이미 처리됐거나 존재하지 않는 가입 요청입니다.");
    return;
  }

  const memberId = crypto.randomUUID();
  await db.transaction(async (tx) => {
    const insertedMembers = await tx.insert(teamMembers).select(
      tx.select({
        id: sql<string>`${memberId}`.as("id"),
        teamId: teamJoinRequests.teamId,
        userId: teamJoinRequests.userId,
        role: sql<"MEMBER">`'MEMBER'`.as("role"),
        canInvite: sql<boolean>`FALSE`.as("can_invite"),
        teamNickname: sql<null>`NULL`.as("team_nickname"),
        isDefault: sql<boolean>`FALSE`.as("is_default"),
        joinedAt: sql<number>`${now}`.as("joined_at"),
      }).from(teamJoinRequests)
        .innerJoin(teams, eq(teams.id, teamJoinRequests.teamId))
        .where(and(
          eq(teamJoinRequests.id, requestId.data), eq(teamJoinRequests.teamId, teamId),
          eq(teamJoinRequests.status, "PENDING"), eq(teams.ownerId, owner.id),
        ))
    ).onConflictDoNothing().returning({ id: teamMembers.id });
    if (!insertedMembers.length) throw new HttpError(409, "이미 처리됐거나 존재하지 않는 가입 요청입니다.");
    const updatedRequests = await tx.update(teamJoinRequests)
      .set({ status: "APPROVED", reviewedAt: now, reviewedBy: owner.id })
      .where(and(
        eq(teamJoinRequests.id, requestId.data), eq(teamJoinRequests.teamId, teamId),
        eq(teamJoinRequests.status, "PENDING"),
        sql`EXISTS (SELECT 1 FROM ${teamMembers} WHERE ${teamMembers.id} = ${memberId} AND ${teamMembers.teamId} = ${teamId})`,
      )).returning({ id: teamJoinRequests.id });
    if (!updatedRequests.length) throw new HttpError(409, "이미 처리됐거나 존재하지 않는 가입 요청입니다.");
  });
}
