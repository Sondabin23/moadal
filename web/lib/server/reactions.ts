import { and, eq, sql } from "drizzle-orm";
import { z } from "zod";
import { getDb } from "@/db";
import { photoReactions, REACTION_KINDS, teamMembers, users, type ReactionKind } from "@/db/schema";
import { getPhotoRecord } from "./album";
import { HttpError } from "./http";

export type ReactionSummary = {
  counts: Record<ReactionKind, number>;
  mine: ReactionKind | null;
  people: { kind: ReactionKind; nickname: string }[];
};

/** Counts, the caller's own reaction and who reacted (current members only). */
export async function getPhotoReactions(teamId: string, photoId: string, userId: string): Promise<ReactionSummary> {
  await getPhotoRecord(teamId, photoId);
  const rows = await getDb().select({
    userId: photoReactions.userId,
    kind: photoReactions.kind,
    nickname: sql<string>`coalesce(${teamMembers.teamNickname}, ${users.nickname})`,
  }).from(photoReactions)
    .innerJoin(teamMembers, and(eq(teamMembers.teamId, photoReactions.teamId), eq(teamMembers.userId, photoReactions.userId)))
    .innerJoin(users, eq(users.id, photoReactions.userId))
    .where(and(eq(photoReactions.teamId, teamId), eq(photoReactions.photoId, photoId)))
    .orderBy(photoReactions.createdAt);
  const counts = Object.fromEntries(REACTION_KINDS.map(kind => [kind, 0])) as Record<ReactionKind, number>;
  for (const row of rows) counts[row.kind]++;
  return {
    counts,
    mine: rows.find(row => row.userId === userId)?.kind ?? null,
    people: rows.map(row => ({ kind: row.kind, nickname: row.nickname })),
  };
}

const reactionSchema = z.object({ kind: z.union([z.enum(REACTION_KINDS), z.null()]) }).strict();

/** Sets, changes or (with null) removes the caller's reaction. */
export async function setPhotoReaction(teamId: string, photoId: string, userId: string, input: unknown): Promise<ReactionSummary> {
  const parsed = reactionSchema.safeParse(input);
  if (!parsed.success) throw new HttpError(400, "반응을 확인해주세요.");
  await getPhotoRecord(teamId, photoId);
  const db = getDb();
  if (parsed.data.kind === null) {
    await db.delete(photoReactions).where(and(eq(photoReactions.photoId, photoId), eq(photoReactions.userId, userId)));
  } else {
    await db.insert(photoReactions)
      .values({ photoId, userId, teamId, kind: parsed.data.kind, createdAt: Date.now() })
      .onConflictDoUpdate({ target: [photoReactions.photoId, photoReactions.userId], set: { kind: parsed.data.kind } });
  }
  return getPhotoReactions(teamId, photoId, userId);
}
