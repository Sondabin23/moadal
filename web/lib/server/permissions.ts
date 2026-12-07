import { and, eq } from "drizzle-orm";
import { getDb } from "@/db";
import { teamMembers } from "@/db/schema";
import { requireUser } from "./auth";
import { HttpError } from "./http";

export async function requireTeamMember(teamId: string) {
  const user = await requireUser();
  if (!teamId || teamId.length > 80) throw new HttpError(404, "팀을 찾을 수 없습니다.");
  const [membership] = await getDb().select().from(teamMembers)
    .where(and(eq(teamMembers.teamId, teamId), eq(teamMembers.userId, user.id)))
    .limit(1);
  if (!membership) throw new HttpError(403, "접근 권한이 없습니다.");
  return { user, membership };
}
