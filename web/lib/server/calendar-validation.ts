import { HttpError } from "@/lib/server/http";
import { EVENT_CATEGORIES, EVENT_CATEGORY_COLORS, EVENT_COLORS, EVENT_RECURRENCES, type EventCategory, type EventColor, type EventRecurrence } from "@/lib/calendar-options";
import { MAX_RECURRING_DURATION_MS } from "@/lib/server/recurrence";

export type CalendarInput = {
  title: string;
  content: string;
  category: EventCategory;
  color: EventColor;
  startAt: number;
  endAt: number;
  allDay: boolean;
  startReminderMinutes: 0 | 10 | 30 | null;
  notifyAtEnd: boolean;
  recurrence: EventRecurrence;
  recurrenceOffsetMinutes: number;
};

const TITLE_MAX_LENGTH = 120;
const CONTENT_MAX_LENGTH = 5000;
const HTML_TAG = /<\s*\/?\s*[a-z!][^>]*>/i;
const DATE_ONLY = /^(\d{4})-(\d{2})-(\d{2})$/;
const DATE_TIME = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2})(?:\.\d{1,3})?)?(?:Z|[+-]\d{2}:\d{2})?$/i;

function objectBody(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new HttpError(400, "요청 내용을 확인해주세요.");
  }
  return value as Record<string, unknown>;
}

function plainText(value: unknown, field: string, maxLength: number, required: boolean): string {
  if (typeof value !== "string") {
    throw new HttpError(400, `${field}을(를) 입력해주세요.`);
  }
  const trimmed = value.trim();
  if (required && !trimmed) {
    throw new HttpError(400, `${field}을(를) 입력해주세요.`);
  }
  if (trimmed.length > maxLength) {
    throw new HttpError(400, `${field}은(는) ${maxLength}자 이하로 입력해주세요.`);
  }
  if (HTML_TAG.test(trimmed) || /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(trimmed)) {
    throw new HttpError(400, `${field}에 사용할 수 없는 문자가 포함되어 있습니다.`);
  }
  return trimmed;
}

function eventCategory(value: unknown): EventCategory {
  if (typeof value !== "string" || !EVENT_CATEGORIES.some(category => category === value)) {
    throw new HttpError(400, "일정 카테고리를 확인해주세요.");
  }
  return value as EventCategory;
}

function eventColor(value: unknown): EventColor {
  if (typeof value !== "string" || !EVENT_COLORS.some(color => color === value)) {
    throw new HttpError(400, "일정 색상을 확인해주세요.");
  }
  return value as EventColor;
}

function validDatePart(year: number, month: number, day: number): boolean {
  const date = new Date(0);
  date.setUTCFullYear(year, month - 1, day);
  return year >= 1 && date.getUTCFullYear() === year && date.getUTCMonth() + 1 === month && date.getUTCDate() === day;
}

function datePart(value: unknown, field: string): string {
  if (typeof value !== "string") {
    throw new HttpError(400, `${field}을(를) 입력해주세요.`);
  }
  const match = DATE_ONLY.exec(value) ?? DATE_TIME.exec(value);
  if (!match || !validDatePart(Number(match[1]), Number(match[2]), Number(match[3]))) {
    throw new HttpError(400, `${field} 형식을 확인해주세요.`);
  }
  if (DATE_TIME.test(value)) {
    const time = DATE_TIME.exec(value)!;
    const parsed = Date.parse(/(?:Z|[+-]\d{2}:\d{2})$/i.test(value) ? value : `${value}Z`);
    if (Number(time[4]) > 23 || Number(time[5]) > 59 || Number(time[6] ?? 0) > 59 || !Number.isFinite(parsed)) {
      throw new HttpError(400, `${field} 형식을 확인해주세요.`);
    }
  }
  return `${match[1]}-${match[2]}-${match[3]}`;
}

function parseTimestamp(value: unknown, field: string, allDay: boolean, isEnd: boolean): number {
  if (allDay) {
    const date = datePart(value, field);
    const midnight = Date.parse(`${date}T00:00:00.000Z`);
    return midnight + (isEnd ? 86_399_999 : 0);
  }
  if (typeof value !== "string") {
    throw new HttpError(400, `${field} 날짜와 시간을 입력해주세요.`);
  }
  const match = DATE_TIME.exec(value);
  if (
    !match ||
    !validDatePart(Number(match[1]), Number(match[2]), Number(match[3])) ||
    Number(match[4]) > 23 ||
    Number(match[5]) > 59 ||
    Number(match[6] ?? 0) > 59
  ) {
    throw new HttpError(400, `${field} 날짜와 시간 형식을 확인해주세요.`);
  }
  // datetime-local values have no offset. Treat them as UTC; the UI sends ISO instants.
  const timestamp = Date.parse(/(?:Z|[+-]\d{2}:\d{2})$/i.test(value) ? value : `${value}Z`);
  if (!Number.isFinite(timestamp)) {
    throw new HttpError(400, `${field} 날짜와 시간 형식을 확인해주세요.`);
  }
  return timestamp;
}

function requireOrder(startAt: number, endAt: number, allDay: boolean): void {
  if (endAt < startAt || (!allDay && endAt === startAt)) {
    throw new HttpError(400, "종료 날짜와 시간은 시작 이후여야 합니다.");
  }
}

function reminderMinutes(value: unknown): 0 | 10 | 30 | null {
  if (value === null || value === undefined) return null;
  if (value === 0 || value === 10 || value === 30) return value;
  throw new HttpError(400, "시작 알림은 시작 시각, 10분 전 또는 30분 전 중에서 선택해주세요.");
}

function endReminder(value: unknown): boolean {
  if (value === undefined) return false;
  if (typeof value !== "boolean") throw new HttpError(400, "종료 알림 설정을 확인해주세요.");
  return value;
}

function eventRecurrence(value: unknown): EventRecurrence {
  if (value === undefined) return "none";
  if (typeof value !== "string" || !EVENT_RECURRENCES.some(item => item === value)) {
    throw new HttpError(400, "반복 설정은 반복 안 함, 매주, 매월, 매년 중에서 선택해주세요.");
  }
  return value as EventRecurrence;
}

function offsetMinutes(value: unknown, fallback: number): number {
  if (value === undefined) return fallback;
  if (typeof value !== "number" || !Number.isInteger(value) || value < -840 || value > 840) {
    throw new HttpError(400, "시간대 정보를 확인해주세요.");
  }
  return value;
}

/** Two occurrences of one series must never overlap. All-day dates need no offset. */
function normalizeRecurrence(input: CalendarInput): CalendarInput {
  if (input.recurrence === "none") return { ...input, recurrenceOffsetMinutes: 0 };
  if (input.endAt - input.startAt > MAX_RECURRING_DURATION_MS[input.recurrence]) {
    throw new HttpError(400, "반복 일정의 기간은 반복 간격보다 짧아야 합니다.");
  }
  return input.allDay ? { ...input, recurrenceOffsetMinutes: 0 } : input;
}

function requireTimedReminders(input: CalendarInput): void {
  if (input.allDay && (input.startReminderMinutes !== null || input.notifyAtEnd)) {
    throw new HttpError(400, "알림을 사용하려면 일정의 시작과 종료 시간을 지정해주세요.");
  }
}

export function parseCalendarCreate(value: unknown): CalendarInput {
  const body = objectBody(value);
  const allDay = body.allDay === undefined ? false : body.allDay;
  if (typeof allDay !== "boolean") {
    throw new HttpError(400, "종일 일정 여부를 확인해주세요.");
  }
  const category = body.category === undefined ? "general" : eventCategory(body.category);
  const input: CalendarInput = {
    title: plainText(body.title, "제목", TITLE_MAX_LENGTH, true),
    content: body.content === undefined ? "" : plainText(body.content, "내용", CONTENT_MAX_LENGTH, false),
    category,
    color: EVENT_CATEGORY_COLORS[category],
    startAt: parseTimestamp(body.startAt, "시작", allDay, false),
    endAt: parseTimestamp(body.endAt, "종료", allDay, true),
    allDay,
    startReminderMinutes: reminderMinutes(body.startReminderMinutes),
    notifyAtEnd: endReminder(body.notifyAtEnd),
    recurrence: eventRecurrence(body.recurrence),
    recurrenceOffsetMinutes: offsetMinutes(body.timezoneOffsetMinutes, 0),
  };
  requireOrder(input.startAt, input.endAt, input.allDay);
  requireTimedReminders(input);
  return normalizeRecurrence(input);
}

export function parseCalendarUpdate(value: unknown, current: CalendarInput): CalendarInput {
  const body = objectBody(value);
  const allowed = ["title", "content", "category", "color", "startAt", "endAt", "allDay", "startReminderMinutes", "notifyAtEnd", "recurrence"];
  if (!allowed.some((key) => Object.hasOwn(body, key))) {
    throw new HttpError(400, "수정할 내용을 입력해주세요.");
  }
  const allDay = body.allDay === undefined ? current.allDay : body.allDay;
  if (typeof allDay !== "boolean") {
    throw new HttpError(400, "종일 일정 여부를 확인해주세요.");
  }
  if (current.allDay && !allDay && (body.startAt === undefined || body.endAt === undefined)) {
    throw new HttpError(400, "시작과 종료 날짜 및 시간을 입력해주세요.");
  }
  const startAt = body.startAt === undefined
    ? (allDay === current.allDay ? current.startAt : parseTimestamp(new Date(current.startAt).toISOString(), "시작", allDay, false))
    : parseTimestamp(body.startAt, "시작", allDay, false);
  const endAt = body.endAt === undefined
    ? (allDay === current.allDay ? current.endAt : parseTimestamp(new Date(current.endAt).toISOString(), "종료", allDay, true))
    : parseTimestamp(body.endAt, "종료", allDay, true);
  requireOrder(startAt, endAt, allDay);
  const category = body.category === undefined ? current.category : eventCategory(body.category);
  const input: CalendarInput = {
    title: body.title === undefined ? current.title : plainText(body.title, "제목", TITLE_MAX_LENGTH, true),
    content: body.content === undefined ? current.content : plainText(body.content, "내용", CONTENT_MAX_LENGTH, false),
    category,
    color: EVENT_CATEGORY_COLORS[category],
    startAt,
    endAt,
    allDay,
    startReminderMinutes: body.startReminderMinutes === undefined ? current.startReminderMinutes : reminderMinutes(body.startReminderMinutes),
    notifyAtEnd: body.notifyAtEnd === undefined ? current.notifyAtEnd : endReminder(body.notifyAtEnd),
    recurrence: body.recurrence === undefined ? current.recurrence : eventRecurrence(body.recurrence),
    recurrenceOffsetMinutes: offsetMinutes(body.timezoneOffsetMinutes, current.recurrenceOffsetMinutes),
  };
  requireTimedReminders(input);
  return normalizeRecurrence(input);
}

export type CalendarSearch = { query: string; authorId: string | null; category: EventCategory | null; color: EventColor | null };

export function parseCalendarSearch(query: URLSearchParams): CalendarSearch {
  const rawQuery = query.get("q")?.trim() ?? "";
  if (rawQuery.length > 100 || /[\u0000-\u001f\u007f]/.test(rawQuery)) {
    throw new HttpError(400, "검색어는 100자 이하로 입력해주세요.");
  }
  const rawAuthor = query.get("authorId");
  if (rawAuthor !== null && (rawAuthor.length < 1 || rawAuthor.length > 80 || !/^[\w-]+$/.test(rawAuthor))) {
    throw new HttpError(400, "작성자 필터를 확인해주세요.");
  }
  const rawCategory = query.get("category");
  const rawColor = query.get("color");
  return {
    query: rawQuery,
    authorId: rawAuthor,
    category: rawCategory === null ? null : eventCategory(rawCategory),
    color: rawColor === null ? null : eventColor(rawColor),
  };
}

export function parseMonth(value: string | null): { start: number; end: number } | null {
  if (value === null) return null;
  const match = /^(\d{4})-(\d{2})$/.exec(value);
  const year = Number(match?.[1]);
  const month = Number(match?.[2]);
  if (!match || year < 1 || month < 1 || month > 12) {
    throw new HttpError(400, "월은 YYYY-MM 형식으로 입력해주세요.");
  }
  const first = new Date(0);
  first.setUTCFullYear(year, month - 1, 1);
  first.setUTCHours(0, 0, 0, 0);
  const next = new Date(0);
  next.setUTCFullYear(year, month, 1);
  next.setUTCHours(0, 0, 0, 0);
  return {
    start: first.getTime(),
    end: next.getTime(),
  };
}

/** Explicit UTC instants let browsers request a bounded local month grid. */
export function parseEventRange(from: string | null, to: string | null): { start: number; end: number } | null {
  if (from === null && to === null) return null;
  if (!from || !to || !DATE_TIME.test(from) || !DATE_TIME.test(to) || !/(?:Z|[+-]\d{2}:\d{2})$/i.test(from) || !/(?:Z|[+-]\d{2}:\d{2})$/i.test(to)) {
    throw new HttpError(400, "조회 기간 형식을 확인해주세요.");
  }
  const start = Date.parse(from), end = Date.parse(to);
  if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start || end - start > 50 * 86_400_000) {
    throw new HttpError(400, "조회 기간은 50일 이내로 지정해주세요.");
  }
  return { start, end };
}
