import { HttpError } from "@/lib/server/http";
import { requireTeamMember } from "@/lib/server/permissions";
import {
  deleteCalendarRow,
  findCalendarRow,
  insertCalendarRow,
  listCalendarRows,
  type CalendarRow,
  updateCalendarRow,
} from "@/lib/server/calendar-repository";
import { parseCalendarCreate, parseCalendarSearch, parseCalendarUpdate, parseEventRange, parseMonth } from "@/lib/server/calendar-validation";
import { clearFutureEventNotifications } from "@/lib/server/notifications";
import { EVENT_CATEGORY_COLORS } from "@/lib/calendar-options";
import { expandOccurrences, type Occurrence } from "@/lib/server/recurrence";

export type CalendarEvent = Omit<CalendarRow, "startAt" | "endAt" | "createdAt" | "updatedAt"> & {
  startAt: string;
  endAt: string;
  createdAt: string;
  updatedAt: string;
  /** For an occurrence of a repeating event: the series' own dates (used when editing). */
  seriesStartAt?: string;
  seriesEndAt?: string;
  /** Unique per occurrence; `id` stays the series id so edit and delete act on the series. */
  occurrenceKey?: string;
};

function serialize(row: CalendarRow, occurrence?: Occurrence): CalendarEvent {
  const event: CalendarEvent = {
    ...row,
    color: EVENT_CATEGORY_COLORS[row.category],
    startAt: new Date(occurrence?.startAt ?? row.startAt).toISOString(),
    endAt: new Date(occurrence?.endAt ?? row.endAt).toISOString(),
    createdAt: new Date(row.createdAt).toISOString(),
    updatedAt: new Date(row.updatedAt).toISOString(),
  };
  if (row.recurrence !== "none") {
    event.seriesStartAt = new Date(row.startAt).toISOString();
    event.seriesEndAt = new Date(row.endAt).toISOString();
    event.occurrenceKey = `${row.id}:${occurrence?.startAt ?? row.startAt}`;
  }
  return event;
}

/** Repeating rows become one entry per occurrence inside the range, ordered by start. */
function expandRows(rows: CalendarRow[], range: { start: number; end: number } | null): CalendarEvent[] {
  if (!range) return rows.map(row => serialize(row));
  const entries = rows.flatMap(row => row.recurrence === "none"
    ? [{ row, occurrence: { startAt: row.startAt, endAt: row.endAt } }]
    : expandOccurrences(row, range.start, range.end).map(occurrence => ({ row, occurrence })));
  entries.sort((a, b) => a.occurrence.startAt - b.occurrence.startAt || a.row.id.localeCompare(b.row.id));
  return entries.map(({ row, occurrence }) => serialize(row, occurrence));
}

async function accessibleEvent(teamId: string, eventId: string): Promise<CalendarRow> {
  if (!eventId || eventId.length > 80) throw new HttpError(404, "일정을 찾을 수 없습니다.");
  const event = await findCalendarRow(teamId, eventId);
  if (!event) throw new HttpError(404, "일정을 찾을 수 없습니다.");
  return event;
}

// CAL-01, CAL-03, SEC-01/02/04: each lookup is scoped to a verified team member.
export async function listTeamEvents(teamId: string, monthValue: string | null, from: string | null = null, to: string | null = null, query: URLSearchParams = new URLSearchParams()): Promise<CalendarEvent[]> {
  await requireTeamMember(teamId);
  const range = parseEventRange(from, to) ?? parseMonth(monthValue);
  const search = parseCalendarSearch(query);
  return expandRows(await listCalendarRows(teamId, range, search), range);
}

export async function getTeamEvent(teamId: string, eventId: string): Promise<CalendarEvent> {
  await requireTeamMember(teamId);
  return serialize(await accessibleEvent(teamId, eventId));
}

// CAL-04/06/07/08: the author and team come from the authenticated session and URL.
export async function createTeamEvent(teamId: string, payload: unknown): Promise<CalendarEvent> {
  const { user } = await requireTeamMember(teamId);
  const input = parseCalendarCreate(payload);
  return serialize(await insertCalendarRow(teamId, user.id, input));
}

// CAL-09/10, SEC-03: authorship is checked here and again in the write predicate.
export async function editTeamEvent(teamId: string, eventId: string, payload: unknown): Promise<CalendarEvent> {
  const { user } = await requireTeamMember(teamId);
  const current = await accessibleEvent(teamId, eventId);
  if (current.userId !== user.id) throw new HttpError(403, "본인이 작성한 일정만 수정할 수 있습니다.");
  const input = parseCalendarUpdate(payload, current);
  const updated = await updateCalendarRow(teamId, eventId, user.id, input);
  if (!updated) throw new HttpError(404, "일정을 찾을 수 없습니다.");
  await clearFutureEventNotifications(eventId);
  return serialize(updated);
}

/** The author, or the team owner moderating the team, deletes an event. */
export async function removeTeamEvent(teamId: string, eventId: string): Promise<void> {
  const { user, membership } = await requireTeamMember(teamId);
  const current = await accessibleEvent(teamId, eventId);
  const isOwner = membership.role === "OWNER";
  if (current.userId !== user.id && !isOwner) throw new HttpError(403, "본인이 작성한 일정만 삭제할 수 있습니다.");
  if (!(await deleteCalendarRow(teamId, eventId, isOwner ? null : user.id))) {
    throw new HttpError(404, "일정을 찾을 수 없습니다.");
  }
}
