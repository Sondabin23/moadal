import { and, asc, eq, gte, lt, ne, or, sql } from "drizzle-orm";
import { getDb } from "@/db";
import { calendarEvents, teamMembers, users } from "@/db/schema";
import type { CalendarInput, CalendarSearch } from "@/lib/server/calendar-validation";
import { EVENT_COLOR_CATEGORIES } from "@/lib/calendar-options";

const eventColumns = {
  id: calendarEvents.id,
  teamId: calendarEvents.teamId,
  userId: calendarEvents.userId,
  title: calendarEvents.title,
  content: calendarEvents.content,
  category: calendarEvents.category,
  color: calendarEvents.color,
  startAt: calendarEvents.startAt,
  endAt: calendarEvents.endAt,
  allDay: calendarEvents.allDay,
  startReminderMinutes: calendarEvents.startReminderMinutes,
  notifyAtEnd: calendarEvents.notifyAtEnd,
  recurrence: calendarEvents.recurrence,
  recurrenceOffsetMinutes: calendarEvents.recurrenceOffsetMinutes,
  createdAt: calendarEvents.createdAt,
  updatedAt: calendarEvents.updatedAt,
  authorNickname: sql<string>`coalesce(${teamMembers.teamNickname}, ${users.nickname})`,
};

export type CalendarRow = {
  id: string;
  teamId: string;
  userId: string;
  title: string;
  content: string;
  category: CalendarInput["category"];
  color: CalendarInput["color"];
  startAt: number;
  endAt: number;
  allDay: boolean;
  startReminderMinutes: 0 | 10 | 30 | null;
  notifyAtEnd: boolean;
  recurrence: CalendarInput["recurrence"];
  recurrenceOffsetMinutes: number;
  createdAt: number;
  updatedAt: number;
  authorNickname: string;
};

export async function listCalendarRows(
  teamId: string,
  month: { start: number; end: number } | null,
  search: CalendarSearch = { query: "", authorId: null, category: null, color: null },
): Promise<CalendarRow[]> {
  const where = and(
    eq(calendarEvents.teamId, teamId),
    // One-off events must overlap the range; a series only has to start before it ends.
    // The caller expands each series into the occurrences inside the range.
    month ? or(
      and(eq(calendarEvents.recurrence, "none"), lt(calendarEvents.startAt, month.end), gte(calendarEvents.endAt, month.start)),
      and(ne(calendarEvents.recurrence, "none"), lt(calendarEvents.startAt, month.end)),
    ) : undefined,
    search.query ? or(
      sql`strpos(lower(${calendarEvents.title}), lower(${search.query})) > 0`,
      sql`strpos(lower(${calendarEvents.content}), lower(${search.query})) > 0`,
    ) : undefined,
    search.authorId ? eq(calendarEvents.userId, search.authorId) : undefined,
    search.category ? eq(calendarEvents.category, search.category) : undefined,
    search.color ? eq(calendarEvents.category, EVENT_COLOR_CATEGORIES[search.color]) : undefined,
  );
  return getDb()
    .select(eventColumns)
    .from(calendarEvents)
    .innerJoin(users, eq(calendarEvents.userId, users.id))
    .leftJoin(teamMembers, and(eq(teamMembers.teamId, calendarEvents.teamId), eq(teamMembers.userId, calendarEvents.userId)))
    .where(where)
    .orderBy(asc(calendarEvents.startAt), asc(calendarEvents.id));
}

export async function findCalendarRow(teamId: string, eventId: string): Promise<CalendarRow | null> {
  const [event] = await getDb()
    .select(eventColumns)
    .from(calendarEvents)
    .innerJoin(users, eq(calendarEvents.userId, users.id))
    .leftJoin(teamMembers, and(eq(teamMembers.teamId, calendarEvents.teamId), eq(teamMembers.userId, calendarEvents.userId)))
    .where(and(eq(calendarEvents.teamId, teamId), eq(calendarEvents.id, eventId)))
    .limit(1);
  return event ?? null;
}

export async function insertCalendarRow(teamId: string, userId: string, input: CalendarInput): Promise<CalendarRow> {
  const id = crypto.randomUUID();
  const now = Date.now();
  await getDb().insert(calendarEvents).values({ id, teamId, userId, ...input, createdAt: now, updatedAt: now });
  const event = await findCalendarRow(teamId, id);
  if (!event) throw new Error("Inserted calendar event is unavailable");
  return event;
}

export async function updateCalendarRow(
  teamId: string,
  eventId: string,
  userId: string,
  input: CalendarInput,
): Promise<CalendarRow | null> {
  const [updated] = await getDb()
    .update(calendarEvents)
    .set({ ...input, updatedAt: Date.now() })
    .where(and(eq(calendarEvents.teamId, teamId), eq(calendarEvents.id, eventId), eq(calendarEvents.userId, userId)))
    .returning({ id: calendarEvents.id });
  return updated ? findCalendarRow(teamId, eventId) : null;
}

/** Delete one event; pass userId to require that user be its author, null for the team owner. */
export async function deleteCalendarRow(teamId: string, eventId: string, userId: string | null): Promise<boolean> {
  const [deleted] = await getDb()
    .delete(calendarEvents)
    .where(and(eq(calendarEvents.teamId, teamId), eq(calendarEvents.id, eventId), userId === null ? undefined : eq(calendarEvents.userId, userId)))
    .returning({ id: calendarEvents.id });
  return Boolean(deleted);
}
