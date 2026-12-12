import { and, eq, sql } from "drizzle-orm";
import { getDb } from "@/db";
import { calendarEvents, photos, teamMembers, users } from "@/db/schema";
import { parseCalendarDate, photoView, type PhotoView } from "./album";
import { HttpError } from "./http";
import { requireTeamMember } from "./permissions";

const MAX_PHOTOS = 24;
const MAX_EVENTS = 10;

export type MemoryEvent = { id: string; title: string; category: string; allDay: boolean; startAt: string; endAt: string; authorNickname: string };
export type MemoryGroup = { yearsAgo: number; date: string; photos: PhotoView[]; events: MemoryEvent[] };

function isLeapYear(year: number): boolean {
  return (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
}

export function parseOffsetMinutes(value: string | null): number {
  const offset = Number(value);
  if (value === null || value === "" || !Number.isInteger(offset) || offset < -840 || offset > 840) {
    throw new HttpError(400, "시간대 정보를 확인해주세요.");
  }
  return offset;
}

/**
 * "N년 전 오늘": photos and one-off events of the same month and day in earlier years.
 * `today` is the member's local date and `offsetMinutes` is Date#getTimezoneOffset(),
 * so photos without a calendar date and timed events use the member's local day.
 */
export async function getTeamMemories(teamId: string, today: string, offsetMinutes: number): Promise<MemoryGroup[]> {
  await requireTeamMember(teamId);
  const year = Number(today.slice(0, 4));
  const monthDay = today.slice(5);
  // On 28 February of a common year, 29 February memories would otherwise never appear.
  const monthDays = monthDay === "02-28" && !isLeapYear(year) ? ["02-28", "02-29"] : [monthDay];
  const offsetMs = offsetMinutes * 60_000;
  const localDay = (column: typeof photos.createdAt | typeof calendarEvents.startAt) =>
    sql<string>`to_char(to_timestamp((${column} - ${offsetMs})::double precision / 1000) AT TIME ZONE 'UTC', 'YYYY-MM-DD')`;
  const photoDay = sql<string>`coalesce(${photos.calendarDate}, ${localDay(photos.createdAt)})`;
  const eventDay = sql<string>`CASE WHEN ${calendarEvents.allDay}
    THEN to_char(to_timestamp(${calendarEvents.startAt}::double precision / 1000) AT TIME ZONE 'UTC', 'YYYY-MM-DD')
    ELSE ${localDay(calendarEvents.startAt)} END`;
  const db = getDb();
  const monthDayList = sql.join(monthDays.map(value => sql`${value}`), sql`, `);

  const [photoRows, eventRows] = await Promise.all([
    db.select({
      photo: photos,
      day: photoDay,
      uploaderNickname: sql<string>`coalesce(${teamMembers.teamNickname}, ${users.nickname})`,
    })
      .from(photos)
      .innerJoin(users, eq(users.id, photos.userId))
      .leftJoin(teamMembers, and(eq(teamMembers.teamId, photos.teamId), eq(teamMembers.userId, photos.userId)))
      .where(and(
        eq(photos.teamId, teamId),
        sql`substr(${photoDay}, 6) IN (${monthDayList})`,
        sql`substr(${photoDay}, 1, 4)::int < ${year}`,
      ))
      .orderBy(sql`${photoDay} DESC`, sql`${photos.isCalendarCover} DESC`, sql`${photos.createdAt} DESC`)
      .limit(MAX_PHOTOS),
    db.select({
      event: calendarEvents,
      day: eventDay,
      authorNickname: sql<string>`coalesce(${teamMembers.teamNickname}, ${users.nickname})`,
    })
      .from(calendarEvents)
      .innerJoin(users, eq(users.id, calendarEvents.userId))
      .leftJoin(teamMembers, and(eq(teamMembers.teamId, calendarEvents.teamId), eq(teamMembers.userId, calendarEvents.userId)))
      .where(and(
        eq(calendarEvents.teamId, teamId),
        // A repeating event recurs every year by design; it is not a memory.
        eq(calendarEvents.recurrence, "none"),
        sql`substr(${eventDay}, 6) IN (${monthDayList})`,
        sql`substr(${eventDay}, 1, 4)::int < ${year}`,
      ))
      .orderBy(sql`${eventDay} DESC`, calendarEvents.startAt)
      .limit(MAX_EVENTS),
  ]);

  const groups = new Map<number, MemoryGroup>();
  const group = (day: string) => {
    const yearsAgo = year - Number(day.slice(0, 4));
    let current = groups.get(yearsAgo);
    if (!current) { current = { yearsAgo, date: day, photos: [], events: [] }; groups.set(yearsAgo, current); }
    return current;
  };
  for (const row of photoRows) group(row.day).photos.push(photoView(row.photo, row.uploaderNickname));
  for (const row of eventRows) {
    group(row.day).events.push({
      id: row.event.id,
      title: row.event.title,
      category: row.event.category,
      allDay: row.event.allDay,
      startAt: new Date(row.event.startAt).toISOString(),
      endAt: new Date(row.event.endAt).toISOString(),
      authorNickname: row.authorNickname,
    });
  }
  return [...groups.values()].sort((a, b) => a.yearsAgo - b.yearsAgo);
}

export function parseMemoryDate(value: string | null): string {
  const date = parseCalendarDate(value);
  if (!date) throw new HttpError(400, "오늘 날짜를 확인해주세요.");
  return date;
}
