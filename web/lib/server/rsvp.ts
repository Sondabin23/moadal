import { and, asc, eq, sql } from "drizzle-orm";
import { z } from "zod";
import { getDb } from "@/db";
import { eventRsvps, RSVP_STATUSES, teamMembers, users, type RsvpStatus } from "@/db/schema";
import { findCalendarRow, type CalendarRow } from "@/lib/server/calendar-repository";
import { HttpError } from "@/lib/server/http";
import { requireTeamMember } from "@/lib/server/permissions";
import { expandOccurrences } from "@/lib/server/recurrence";

// EVT-RSVP: members answer yes / no / maybe for a meeting or trip. A repeating event
// keeps a separate answer per occurrence, keyed by the occurrence start (UTC ms);
// a one-off event uses 0.

export type RsvpSummary = {
  occurrenceAt: number;
  mine: RsvpStatus | null;
  counts: Record<RsvpStatus, number>;
  responses: { userId: string; nickname: string; status: RsvpStatus }[];
  memberCount: number;
};

async function rsvpTarget(teamId: string, eventId: string, rawOccurrence: unknown): Promise<{ event: CalendarRow; occurrenceAt: number }> {
  if (!eventId || eventId.length > 80) throw new HttpError(404, "일정을 찾을 수 없습니다.");
  const event = await findCalendarRow(teamId, eventId);
  if (!event) throw new HttpError(404, "일정을 찾을 수 없습니다.");
  if (event.recurrence === "none") return { event, occurrenceAt: 0 };
  const occurrenceAt = Number(rawOccurrence);
  const valid = Number.isSafeInteger(occurrenceAt) &&
    expandOccurrences(event, occurrenceAt, occurrenceAt + 1).some(item => item.startAt === occurrenceAt);
  if (!valid) throw new HttpError(400, "반복 일정의 날짜를 확인해주세요.");
  return { event, occurrenceAt };
}

async function summary(teamId: string, eventId: string, occurrenceAt: number, userId: string): Promise<RsvpSummary> {
  const db = getDb();
  const rows = await db.select({
    userId: eventRsvps.userId,
    status: eventRsvps.status,
    nickname: sql<string>`coalesce(${teamMembers.teamNickname}, ${users.nickname})`,
  }).from(eventRsvps)
    .innerJoin(users, eq(users.id, eventRsvps.userId))
    // Only current members count; a former member's answer stays hidden.
    .innerJoin(teamMembers, and(eq(teamMembers.teamId, eventRsvps.teamId), eq(teamMembers.userId, eventRsvps.userId)))
    .where(and(eq(eventRsvps.teamId, teamId), eq(eventRsvps.eventId, eventId), eq(eventRsvps.occurrenceAt, occurrenceAt)))
    .orderBy(asc(eventRsvps.updatedAt));
  const [{ memberCount }] = await db.select({ memberCount: sql<number>`count(*)::int` })
    .from(teamMembers).where(eq(teamMembers.teamId, teamId));
  const counts = { yes: 0, no: 0, maybe: 0 } as Record<RsvpStatus, number>;
  rows.forEach(row => { counts[row.status] += 1; });
  return {
    occurrenceAt,
    mine: rows.find(row => row.userId === userId)?.status ?? null,
    counts,
    responses: rows,
    memberCount,
  };
}

export async function getRsvps(teamId: string, eventId: string, rawOccurrence: string | null): Promise<RsvpSummary> {
  const { user } = await requireTeamMember(teamId);
  const { occurrenceAt } = await rsvpTarget(teamId, eventId, rawOccurrence);
  return summary(teamId, eventId, occurrenceAt, user.id);
}

const answerSchema = z.object({
  status: z.enum(RSVP_STATUSES).nullable(),
  occurrenceAt: z.number().int().nonnegative().optional(),
}).strict();

/** Set or clear (status null) the caller's own answer. */
export async function answerRsvp(teamId: string, eventId: string, payload: unknown): Promise<RsvpSummary> {
  const { user } = await requireTeamMember(teamId);
  const parsed = answerSchema.safeParse(payload);
  if (!parsed.success) throw new HttpError(400, "참석 여부를 확인해주세요.");
  const { occurrenceAt } = await rsvpTarget(teamId, eventId, parsed.data.occurrenceAt ?? 0);
  const db = getDb();
  const key = and(eq(eventRsvps.eventId, eventId), eq(eventRsvps.occurrenceAt, occurrenceAt), eq(eventRsvps.userId, user.id));
  if (parsed.data.status === null) {
    await db.delete(eventRsvps).where(key);
  } else {
    const now = Date.now();
    await db.insert(eventRsvps)
      .values({ eventId, occurrenceAt, userId: user.id, teamId, status: parsed.data.status, updatedAt: now })
      .onConflictDoUpdate({
        target: [eventRsvps.eventId, eventRsvps.occurrenceAt, eventRsvps.userId],
        set: { status: parsed.data.status, updatedAt: now },
      });
  }
  return summary(teamId, eventId, occurrenceAt, user.id);
}
