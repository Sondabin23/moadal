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

export type CalendarEvent = Omit<CalendarRow, "startAt" | "endAt" | "createdAt" | "updatedAt"> & {
  startAt: string;
  endAt: string;
  createdAt: string;
  updatedAt: string;
};

function serialize(row: CalendarRow): CalendarEvent {
  return {
    ...row,
    color: EVENT_CATEGORY_COLORS[row.category],
    startAt: new Date(row.startAt).toISOString(),
    endAt: new Date(row.endAt).toISOString(),
    createdAt: new Date(row.createdAt).toISOString(),
    updatedAt: new Date(row.updatedAt).toISOString(),
  };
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
  return (await listCalendarRows(teamId, range, search)).map(serialize);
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

export async function removeTeamEvent(teamId: string, eventId: string): Promise<void> {
  const { user } = await requireTeamMember(teamId);
  const current = await accessibleEvent(teamId, eventId);
  if (current.userId !== user.id) throw new HttpError(403, "본인이 작성한 일정만 삭제할 수 있습니다.");
  if (!(await deleteCalendarRow(teamId, eventId, user.id))) {
    throw new HttpError(404, "일정을 찾을 수 없습니다.");
  }
}
