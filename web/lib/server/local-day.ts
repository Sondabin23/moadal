import { sql } from "drizzle-orm";
import { calendarEvents, photos } from "@/db/schema";

/** The member's local calendar day as YYYY-MM-DD in SQL (offset is Date#getTimezoneOffset() in ms). */
export function localDaySql(column: typeof photos.createdAt | typeof calendarEvents.startAt, offsetMs: number) {
  // Inlined as a literal: GROUP BY and DISTINCT ON only match expressions that are textually identical,
  // and a bound parameter gets a new placeholder each time it appears.
  if (!Number.isSafeInteger(offsetMs)) throw new Error("Invalid time zone offset.");
  return sql<string>`to_char(to_timestamp((${column} - ${sql.raw(String(offsetMs))})::double precision / 1000) AT TIME ZONE 'UTC', 'YYYY-MM-DD')`;
}

/** The day a photo belongs to: its calendar date, else the local upload day. */
export function photoDaySql(offsetMs: number) {
  return sql<string>`coalesce(${photos.calendarDate}, ${localDaySql(photos.createdAt, offsetMs)})`;
}
