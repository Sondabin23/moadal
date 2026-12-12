import type { EventRecurrence } from "@/lib/calendar-options";

const DAY_MS = 86_400_000;
const WEEK_MS = 7 * DAY_MS;
// Weekly series over a 50-day window need ~8 steps; skipped 31sts/29 Februarys add a few.
const MAX_STEPS = 1000;

/** The longest event each repeat allows, so two occurrences of one series never overlap. */
export const MAX_RECURRING_DURATION_MS: Record<Exclude<EventRecurrence, "none">, number> = {
  weekly: WEEK_MS - 1,
  monthly: 28 * DAY_MS - 1,
  yearly: 365 * DAY_MS - 1,
};

export type RecurringSeries = {
  startAt: number;
  endAt: number;
  recurrence: EventRecurrence;
  recurrenceOffsetMinutes: number;
};

export type Occurrence = { startAt: number; endAt: number };

/**
 * Start of the n-th occurrence, or null when that month has no such day
 * (a monthly series on the 31st, a yearly one on 29 February): those are skipped.
 * Monthly and yearly steps use the author's wall-clock date via the stored offset.
 */
export function occurrenceStart(series: RecurringSeries, n: number): number | null {
  if (series.recurrence === "none") return n === 0 ? series.startAt : null;
  if (series.recurrence === "weekly") return series.startAt + n * WEEK_MS;
  const offsetMs = series.recurrenceOffsetMinutes * 60_000;
  const local = new Date(series.startAt - offsetMs);
  const year = local.getUTCFullYear(), month = local.getUTCMonth(), day = local.getUTCDate();
  const targetYear = series.recurrence === "yearly" ? year + n : year + Math.floor((month + n) / 12);
  const targetMonth = series.recurrence === "yearly" ? month : (((month + n) % 12) + 12) % 12;
  const shifted = new Date(local.getTime());
  shifted.setUTCFullYear(targetYear, targetMonth, day);
  if (shifted.getUTCMonth() !== targetMonth || shifted.getUTCDate() !== day) return null;
  return shifted.getTime() + offsetMs;
}

/** A conservative first step whose occurrence ends no later than `rangeStart`. */
function firstStep(series: RecurringSeries, rangeStart: number): number {
  const before = rangeStart - (series.endAt - series.startAt) - series.startAt;
  if (before <= 0) return 0;
  if (series.recurrence === "weekly") return Math.max(0, Math.floor(before / WEEK_MS) - 1);
  if (series.recurrence === "monthly") return Math.max(0, Math.floor(before / (31 * DAY_MS)) - 1);
  if (series.recurrence === "yearly") return Math.max(0, Math.floor(before / (366 * DAY_MS)) - 1);
  return 0;
}

/**
 * Occurrences that overlap [rangeStart, rangeEnd): start before the end and end at or
 * after the start, the same rule the database uses for one-off events.
 */
export function expandOccurrences(series: RecurringSeries, rangeStart: number, rangeEnd: number): Occurrence[] {
  const duration = series.endAt - series.startAt;
  if (series.recurrence === "none") {
    return series.startAt < rangeEnd && series.endAt >= rangeStart ? [{ startAt: series.startAt, endAt: series.endAt }] : [];
  }
  const result: Occurrence[] = [];
  for (let n = firstStep(series, rangeStart), steps = 0; steps < MAX_STEPS; n++, steps++) {
    const startAt = occurrenceStart(series, n);
    if (startAt === null) continue;
    if (startAt >= rangeEnd) break;
    const endAt = startAt + duration;
    if (endAt >= rangeStart) result.push({ startAt, endAt });
  }
  return result;
}

/** The first occurrence that has not ended at `now`, looking at most `horizonMs` ahead. */
export function nextOccurrence(series: RecurringSeries, now: number, horizonMs = 400 * DAY_MS): Occurrence | null {
  return expandOccurrences(series, now, now + horizonMs)[0] ?? null;
}
