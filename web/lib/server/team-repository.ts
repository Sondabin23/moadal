import { and, asc, count, eq } from "drizzle-orm";
import { getDb } from "@/db";
import { teamMembers, teams, users } from "@/db/schema";

export async function findTeamByCode(code: string) {
  const [team] = await getDb().select().from(teams).where(eq(teams.inviteCode, code)).limit(1);
  return team ?? null;
}

export async function findTeamById(teamId: string) {
  const [team] = await getDb().select().from(teams).where(eq(teams.id, teamId)).limit(1);
  return team ?? null;
}

export async function countTeamMembers(teamId: string): Promise<number> {
  const [row] = await getDb().select({ count: count() }).from(teamMembers).where(eq(teamMembers.teamId, teamId));
  return row?.count ?? 0;
}

export async function listUserTeams(userId: string) {
  return getDb().select({ team: teams, membership: teamMembers })
    .from(teamMembers)
    .innerJoin(teams, eq(teams.id, teamMembers.teamId))
    .where(eq(teamMembers.userId, userId))
    .orderBy(asc(teams.createdAt));
}

export async function findMembership(teamId: string, userId: string) {
  const [membership] = await getDb().select().from(teamMembers)
    .where(and(eq(teamMembers.teamId, teamId), eq(teamMembers.userId, userId)))
    .limit(1);
  return membership ?? null;
}

export async function listTeamMembers(teamId: string) {
  return getDb().select({ membership: teamMembers, user: users })
    .from(teamMembers)
    .innerJoin(users, eq(users.id, teamMembers.userId))
    .where(eq(teamMembers.teamId, teamId))
    .orderBy(asc(teamMembers.joinedAt));
}

