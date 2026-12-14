import { and, count, desc, eq, inArray, ne, sql } from "drizzle-orm";
import { getDb } from "@/db";
import { calendarEvents, photos, teamMembers, users } from "@/db/schema";
import { photoView, type PhotoView } from "./album";
import { HttpError } from "./http";
import { expandOccurrences } from "./recurrence";

const DAY_MS = 86_400_000;
const MAX_HIGHLIGHTS = 60;
const MAX_MONTH_PHOTOS = 300;
const HIGHLIGHT_CATEGORIES = new Set(["meeting", "trip", "anniversary"]);

export type YearbookEvent = {
  id: string; title: string; category: string; allDay: boolean; startAt: string; endAt: string;
  authorNickname: string; recurring: boolean; photoCount: number; cover: PhotoView | null;
};
export type YearbookMonth = { month: number; photoCount: number; eventCount: number; cover: PhotoView | null };
export type Yearbook = {
  years: number[];
  year: number | null;
  summary: {
    photoCount: number; eventCount: number; tripCount: number; meetingCount: number; anniversaryCount: number;
    busiestMonth: number | null; contributors: { nickname: string; photoCount: number }[];
  } | null;
  months: YearbookMonth[];
  highlights: YearbookEvent[];
};

export function parseYear(value: string | null): number | null {
  if (value === null || value === "") return null;
  const year = Number(value);
  if (!Number.isInteger(year) || year < 2000 || year > 2100) throw new HttpError(400, "연도를 확인해주세요.");
  return year;
}

export function parseMonth(value: string | null): number | null {
  if (value === null || value === "") return null;
  const month = Number(value);
  if (!Number.isInteger(month) || month < 1 || month > 12) throw new HttpError(400, "월을 확인해주세요.");
  return month;
}

/** The member's local calendar day as YYYY-MM-DD in SQL (offset is Date#getTimezoneOffset()). */
function localDaySql(column: typeof photos.createdAt | typeof calendarEvents.startAt, offsetMs: number) {
  // Inlined as a literal: GROUP BY and DISTINCT ON only match expressions that are textually identical,
  // and a bound parameter gets a new placeholder each time it appears.
  if (!Number.isSafeInteger(offsetMs)) throw new Error("Invalid time zone offset.");
  return sql<string>`to_char(to_timestamp((${column} - ${sql.raw(String(offsetMs))})::double precision / 1000) AT TIME ZONE 'UTC', 'YYYY-MM-DD')`;
}

function localDay(ms: number, offsetMs: number, allDay: boolean): string {
  return new Date(allDay ? ms : ms - offsetMs).toISOString().slice(0, 10);
}

const nicknameSql = sql<string>`coalesce(${teamMembers.teamNickname}, ${users.nickname})`;

/**
 * The year-end album: which years have memories, and for one year the totals, a cover per
 * month and the trips, meetings and anniversaries that already happened (repeats included).
 */
export async function getYearbook(teamId: string, requestedYear: number | null, offsetMinutes: number, now = Date.now()): Promise<Yearbook> {
  const db = getDb();
  const offsetMs = offsetMinutes * 60_000;
  const photoDay = sql<string>`coalesce(${photos.calendarDate}, ${localDaySql(photos.createdAt, offsetMs)})`;
  const eventDay = sql<string>`CASE WHEN ${calendarEvents.allDay}
    THEN to_char(to_timestamp(${calendarEvents.startAt}::double precision / 1000) AT TIME ZONE 'UTC', 'YYYY-MM-DD')
    ELSE ${localDaySql(calendarEvents.startAt, offsetMs)} END`;

  const [photoYears, eventYears, seriesRows] = await Promise.all([
    db.selectDistinct({ year: sql<string>`substr(${photoDay}, 1, 4)` }).from(photos).where(eq(photos.teamId, teamId)),
    db.selectDistinct({ year: sql<string>`substr(${eventDay}, 1, 4)` }).from(calendarEvents)
      .where(and(eq(calendarEvents.teamId, teamId), eq(calendarEvents.recurrence, "none"), sql`${calendarEvents.startAt} <= ${now}`)),
    db.select({ event: calendarEvents, authorNickname: nicknameSql }).from(calendarEvents)
      .innerJoin(users, eq(users.id, calendarEvents.userId))
      .leftJoin(teamMembers, and(eq(teamMembers.teamId, calendarEvents.teamId), eq(teamMembers.userId, calendarEvents.userId)))
      .where(and(eq(calendarEvents.teamId, teamId), ne(calendarEvents.recurrence, "none"), sql`${calendarEvents.startAt} <= ${now}`)),
  ]);
  const currentYear = Number(localDay(now, offsetMs, false).slice(0, 4));
  const yearSet = new Set<number>();
  for (const row of [...photoYears, ...eventYears]) yearSet.add(Number(row.year));
  // A repeating series has happened in every year from its start up to now.
  for (const { event } of seriesRows) {
    for (let year = Number(localDay(event.startAt, offsetMs, event.allDay).slice(0, 4)); year <= currentYear; year++) yearSet.add(year);
  }
  const years = [...yearSet].filter(year => Number.isInteger(year) && year > 1999).sort((a, b) => b - a);
  const year = requestedYear ?? years[0] ?? null;
  if (year === null) return { years, year: null, summary: null, months: [], highlights: [] };

  const yearText = String(year);
  const teamYearPhotos = and(eq(photos.teamId, teamId), sql`substr(${photoDay}, 1, 4) = ${yearText}`);
  const [monthCounts, covers, contributors, oneOffEvents] = await Promise.all([
    db.select({ month: sql<string>`substr(${photoDay}, 6, 2)`, value: count() }).from(photos)
      .where(teamYearPhotos).groupBy(sql`substr(${photoDay}, 6, 2)`),
    // One cover per month: the chosen calendar cover first, then the most recent photo.
    db.selectDistinctOn([sql`substr(${photoDay}, 6, 2)`], { month: sql<string>`substr(${photoDay}, 6, 2)`, photo: photos, uploaderNickname: nicknameSql })
      .from(photos)
      .innerJoin(users, eq(users.id, photos.userId))
      .leftJoin(teamMembers, and(eq(teamMembers.teamId, photos.teamId), eq(teamMembers.userId, photos.userId)))
      .where(teamYearPhotos)
      .orderBy(sql`substr(${photoDay}, 6, 2)`, desc(photos.isCalendarCover), desc(photos.createdAt), desc(photos.id)),
    db.select({ nickname: nicknameSql, value: count() }).from(photos)
      .innerJoin(users, eq(users.id, photos.userId))
      .leftJoin(teamMembers, and(eq(teamMembers.teamId, photos.teamId), eq(teamMembers.userId, photos.userId)))
      .where(teamYearPhotos)
      .groupBy(photos.userId, teamMembers.teamNickname, users.nickname)
      .orderBy(desc(count())).limit(5),
    db.select({ event: calendarEvents, authorNickname: nicknameSql, day: eventDay }).from(calendarEvents)
      .innerJoin(users, eq(users.id, calendarEvents.userId))
      .leftJoin(teamMembers, and(eq(teamMembers.teamId, calendarEvents.teamId), eq(teamMembers.userId, calendarEvents.userId)))
      .where(and(eq(calendarEvents.teamId, teamId), eq(calendarEvents.recurrence, "none"),
        sql`${calendarEvents.startAt} <= ${now}`, sql`substr(${eventDay}, 1, 4) = ${yearText}`))
      .orderBy(calendarEvents.startAt),
  ]);

  type Item = { event: typeof calendarEvents.$inferSelect; authorNickname: string; startAt: number; endAt: number; day: string };
  const items: Item[] = oneOffEvents.map(row => ({ event: row.event, authorNickname: row.authorNickname,
    startAt: row.event.startAt, endAt: row.event.endAt, day: row.day }));
  // Expand repeats over the year with a day of slack for time zones, then keep local-year days.
  const rangeStart = Date.UTC(year, 0, 1) - 2 * DAY_MS;
  const rangeEnd = Math.min(Date.UTC(year + 1, 0, 1) + 2 * DAY_MS, now + 1);
  for (const { event, authorNickname } of seriesRows) {
    for (const occurrence of expandOccurrences(event, rangeStart, rangeEnd)) {
      if (occurrence.startAt > now) continue;
      const day = localDay(occurrence.startAt, offsetMs, event.allDay);
      if (day.startsWith(yearText)) items.push({ event, authorNickname, startAt: occurrence.startAt, endAt: occurrence.endAt, day });
    }
  }
  items.sort((a, b) => a.startAt - b.startAt);

  const months: YearbookMonth[] = Array.from({ length: 12 }, (_, index) => ({ month: index + 1, photoCount: 0, eventCount: 0, cover: null }));
  for (const row of monthCounts) { const month = months[Number(row.month) - 1]; if (month) month.photoCount = row.value; }
  for (const row of covers) { const month = months[Number(row.month) - 1]; if (month) month.cover = photoView(row.photo, row.uploaderNickname); }
  for (const item of items) { const month = months[Number(item.day.slice(5, 7)) - 1]; if (month) month.eventCount++; }

  const highlightItems = items.filter(item => HIGHLIGHT_CATEGORIES.has(item.event.category)).slice(0, MAX_HIGHLIGHTS);
  const highlightIds = [...new Set(highlightItems.map(item => item.event.id))];
  const [linkedCounts, linkedCovers] = highlightIds.length ? await Promise.all([
    db.select({ eventId: photos.eventId, value: count() }).from(photos)
      .where(and(eq(photos.teamId, teamId), inArray(photos.eventId, highlightIds))).groupBy(photos.eventId),
    db.selectDistinctOn([photos.eventId], { photo: photos, uploaderNickname: nicknameSql }).from(photos)
      .innerJoin(users, eq(users.id, photos.userId))
      .leftJoin(teamMembers, and(eq(teamMembers.teamId, photos.teamId), eq(teamMembers.userId, photos.userId)))
      .where(and(eq(photos.teamId, teamId), inArray(photos.eventId, highlightIds)))
      .orderBy(photos.eventId, desc(photos.createdAt), desc(photos.id)),
  ]) : [[], []];
  const linkedCountById = new Map(linkedCounts.map(row => [row.eventId, row.value]));
  const linkedCoverById = new Map(linkedCovers.map(row => [row.photo.eventId, photoView(row.photo, row.uploaderNickname)]));

  const photoCount = months.reduce((sum, month) => sum + month.photoCount, 0);
  const busiest = months.reduce((best, month) => month.photoCount > (best?.photoCount ?? 0) ? month : best, null as YearbookMonth | null);
  const categoryCount = (category: string) => items.filter(item => item.event.category === category).length;
  return {
    years: years.includes(year) ? years : [...years, year].sort((a, b) => b - a),
    year,
    summary: {
      photoCount,
      eventCount: items.length,
      tripCount: categoryCount("trip"),
      meetingCount: categoryCount("meeting"),
      anniversaryCount: categoryCount("anniversary"),
      busiestMonth: busiest?.month ?? null,
      contributors: contributors.map(row => ({ nickname: row.nickname, photoCount: row.value })),
    },
    months,
    highlights: highlightItems.map(item => ({
      id: item.event.id,
      title: item.event.title,
      category: item.event.category,
      allDay: item.event.allDay,
      startAt: new Date(item.startAt).toISOString(),
      endAt: new Date(item.endAt).toISOString(),
      authorNickname: item.authorNickname,
      recurring: item.event.recurrence !== "none",
      photoCount: linkedCountById.get(item.event.id) ?? 0,
      cover: linkedCoverById.get(item.event.id) ?? null,
    })),
  };
}

/** Photos of one local month, oldest first, for the month view of the year album. */
export async function getYearbookMonthPhotos(teamId: string, year: number, month: number, offsetMinutes: number): Promise<{ photos: PhotoView[]; truncated: boolean }> {
  const offsetMs = offsetMinutes * 60_000;
  const photoDay = sql<string>`coalesce(${photos.calendarDate}, ${localDaySql(photos.createdAt, offsetMs)})`;
  const prefix = `${year}-${String(month).padStart(2, "0")}`;
  const rows = await getDb().select({ photo: photos, uploaderNickname: nicknameSql }).from(photos)
    .innerJoin(users, eq(users.id, photos.userId))
    .leftJoin(teamMembers, and(eq(teamMembers.teamId, photos.teamId), eq(teamMembers.userId, photos.userId)))
    .where(and(eq(photos.teamId, teamId), sql`substr(${photoDay}, 1, 7) = ${prefix}`))
    .orderBy(photoDay, photos.createdAt, photos.id)
    .limit(MAX_MONTH_PHOTOS + 1);
  return {
    photos: rows.slice(0, MAX_MONTH_PHOTOS).map(row => photoView(row.photo, row.uploaderNickname)),
    truncated: rows.length > MAX_MONTH_PHOTOS,
  };
}
