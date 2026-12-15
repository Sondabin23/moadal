"use client";

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type ChangeEvent, type FormEvent, type MouseEvent, type TouchEvent as ReactTouchEvent } from "react";
import { createPortal } from "react-dom";
import { CalendarDays, ChevronLeft, ChevronRight, Clock3, Image as ImageIcon, ImagePlus, Plus, Repeat, Search, Star, Trash2, UserRound, X, Edit3 } from "lucide-react";
import { api, formatDate, json, localDate, localTime } from "@/lib/client/api";
import { PHOTO_ACCEPT, uploadPhotoFiles } from "@/lib/client/photo-upload";
import { EVENT_CATEGORIES, EVENT_CATEGORY_COLORS, EVENT_CATEGORY_LABELS, EVENT_COLOR_LABELS, EVENT_RECURRENCES, EVENT_RECURRENCE_LABELS, type EventCategory, type EventRecurrence } from "@/lib/calendar-options";
import EventPhotos from "./EventPhotos";
import EventRsvp, { eventTakesRsvp } from "./EventRsvp";
import EventBoard from "./EventBoard";
import type { EventItem, Photo, Team, User } from "./types";
import { Empty, Loading, Modal, Pill } from "./ui";

type ReminderMinutes = null | 0 | 10 | 30;
type EventForm = { title: string; content: string; category: EventCategory; startDate: string; startTime: string; endDate: string; endTime: string; allDay: boolean; startReminderMinutes: ReminderMinutes; notifyAtEnd: boolean; recurrence: EventRecurrence };
type EventWithReminders = EventItem & { startReminderMinutes?: ReminderMinutes; notifyAtEnd?: boolean };
type WeekBar = { event: EventItem; startIndex: number; endIndex: number; lane: number; startsBefore: boolean; continuesAfter: boolean };
const DESKTOP_BAR_LANE_STEP = 28;
const MOBILE_BAR_LANE_STEP = 20;
const today = () => localDate(new Date().toISOString());
const blank = (date: string): EventForm => ({ title: "", content: "", category: "general", startDate: date, startTime: "09:00", endDate: date, endTime: "10:00", allDay: false, startReminderMinutes: null, notifyAtEnd: false, recurrence: "none" });
function eventDate(value: string, allDay: boolean) { return allDay ? value.slice(0, 10) : localDate(value); }
/** Editing an occurrence edits the whole series, so the form starts from the series dates. */
function formFrom(event: EventWithReminders): EventForm { const startAt = event.seriesStartAt ?? event.startAt, endAt = event.seriesEndAt ?? event.endAt; return { title: event.title, content: event.content || "", category: event.category, startDate: eventDate(startAt, event.allDay), startTime: localTime(startAt), endDate: eventDate(endAt, event.allDay), endTime: localTime(endAt), allDay: event.allDay, recurrence: event.recurrence ?? "none", startReminderMinutes: event.startReminderMinutes === 0 || event.startReminderMinutes === 10 || event.startReminderMinutes === 30 ? event.startReminderMinutes : null, notifyAtEnd: Boolean(event.notifyAtEnd) }; }
/** Occurrences of one repeating event share an id; this key is unique per occurrence. */
function eventKey(event: EventItem) { return event.occurrenceKey ?? event.id; }
function dateKey(date: Date) { return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`; }
function dateFromKey(value: string) {
  const [year, month, date] = value.split("-").map(Number);
  return new Date(year, month - 1, date);
}
function eventDisplayRange(event: EventItem) {
  const start = eventDate(event.startAt, event.allDay);
  let end = eventDate(event.endAt, event.allDay);
  if (!event.allDay && localTime(event.endAt) === "00:00" && new Date(event.endAt).getTime() > new Date(event.startAt).getTime()) {
    const midnight = dateFromKey(end);
    end = dateKey(new Date(midnight.getFullYear(), midnight.getMonth(), midnight.getDate() - 1));
  }
  return { start, end };
}
function buildWeekBars(days: Date[], events: EventItem[]): { bars: WeekBar[]; laneCount: number } {
  const keys = days.map(dateKey);
  const first = keys[0], last = keys[6];
  const candidates = events.flatMap(event => {
    const { start, end } = eventDisplayRange(event);
    if (start >= end || start > last || end < first) return [];
    return [{
      event, startIndex: start <= first ? 0 : keys.indexOf(start), endIndex: end >= last ? 6 : keys.indexOf(end),
      startsBefore: start < first, continuesAfter: end > last,
    }];
  }).sort((a, b) => a.event.startAt.localeCompare(b.event.startAt) || b.endIndex - a.endIndex || eventKey(a.event).localeCompare(eventKey(b.event)));
  const occupiedThrough: number[] = [];
  const bars = candidates.map(candidate => {
    let lane = occupiedThrough.findIndex(lastDay => lastDay < candidate.startIndex);
    if (lane < 0) lane = occupiedThrough.length;
    occupiedThrough[lane] = candidate.endIndex;
    return { ...candidate, lane };
  });
  return { bars, laneCount: occupiedThrough.length };
}
function dayBounds(day: string) {
  const [year, month, date] = day.split("-").map(Number);
  return {
    from: new Date(year, month - 1, date).toISOString(),
    to: new Date(year, month - 1, date + 1).toISOString(),
  };
}
function folderTransform(origin: DOMRect, destination: DOMRect) {
  const x = origin.left + origin.width / 2 - destination.left - destination.width / 2;
  const y = origin.top + origin.height / 2 - destination.top - destination.height / 2;
  const scaleX = Math.max(0.08, origin.width / destination.width);
  const scaleY = Math.max(0.08, origin.height / destination.height);
  return `translate(${x}px, ${y}px) scale(${scaleX}, ${scaleY})`;
}

export default function CalendarView({ team, user, notify, refreshToken = 0, focusEventId = null, onRefreshComplete }: { team: Team; user: User; notify: (message: string) => void; refreshToken?: number; focusEventId?: string | null; onRefreshComplete?: () => void }) {
  const [month, setMonth] = useState(() => new Date(new Date().getFullYear(), new Date().getMonth(), 1));
  const [selected, setSelected] = useState(today);
  const [period, setPeriod] = useState<"month" | "week">("month");
  const [slideDirection, setSlideDirection] = useState<"previous" | "next" | null>(null);
  const [slideVersion, setSlideVersion] = useState(0);
  const [events, setEvents] = useState<EventItem[]>([]);
  const [searchText, setSearchText] = useState("");
  const [authorFilter, setAuthorFilter] = useState("");
  const [categoryFilter, setCategoryFilter] = useState("");
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [loading, setLoading] = useState(true);
  const [form, setForm] = useState<EventForm | null>(null);
  const [editing, setEditing] = useState<EventItem | null>(null);
  const [detail, setDetail] = useState<EventItem | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [openDay, setOpenDay] = useState<string | null>(null);
  const [dayPhotos, setDayPhotos] = useState<Photo[]>([]);
  const [photoGridSnapshot, setPhotoGridSnapshot] = useState<{ key: string; photos: Photo[] } | null>(null);
  const [photosLoading, setPhotosLoading] = useState(false);
  const [photosError, setPhotosError] = useState("");
  const [photoUploadError, setPhotoUploadError] = useState("");
  const [photoUploading, setPhotoUploading] = useState(false);
  const [settingCoverId, setSettingCoverId] = useState<string | null>(null);
  const [photoRequestVersion, setPhotoRequestVersion] = useState(0);
  const [photoPreview, setPhotoPreview] = useState<Photo | null>(null);
  const eventLoadId = useRef(0);
  const lastRefreshToken = useRef(refreshToken);
  const calendarGridRef = useRef<HTMLDivElement | null>(null);
  const focusDayAfterSearch = useRef<string | null>(null);
  const touchStart = useRef<{ x: number; y: number; vertical: boolean } | null>(null);
  const suppressClickUntil = useRef(0);
  const originRect = useRef<DOMRect | null>(null);
  const originButton = useRef<HTMLButtonElement | null>(null);
  const folderRef = useRef<HTMLDivElement | null>(null);
  const folderCloseRef = useRef<HTMLButtonElement | null>(null);
  const folderAnimation = useRef<Animation | null>(null);
  const photoInputRef = useRef<HTMLInputElement | null>(null);
  const lastPhotoDay = useRef<string | null>(null);
  const isClosing = useRef(false);
  const monthString = `${month.getFullYear()}-${String(month.getMonth() + 1).padStart(2, "0")}`;
  const activeFilters = Boolean(searchText.trim() || authorFilter || categoryFilter);
  const authors = useMemo(() => Array.from(new Map(events.map(event => [event.userId, event.authorNickname])).entries()).sort((a, b) => a[1].localeCompare(b[1], "ko")), [events]);
  const visibleEvents = useMemo(() => {
    const query = searchText.trim().toLocaleLowerCase("ko");
    return events.filter(event =>
      (!query || event.title.toLocaleLowerCase("ko").includes(query) || event.content.toLocaleLowerCase("ko").includes(query)) &&
      (!authorFilter || event.userId === authorFilter) &&
      (!categoryFilter || event.category === categoryFilter),
    );
  }, [events, searchText, authorFilter, categoryFilter]);
  const monthResults = useMemo(() => {
    const firstDay = `${monthString}-01`;
    const next = new Date(month.getFullYear(), month.getMonth() + 1, 1);
    const nextDay = dateKey(next);
    return visibleEvents.filter(event => {
      const start = eventDate(event.startAt, event.allDay);
      const end = eventDate(event.endAt, event.allDay);
      const endsAtFirstMidnight = !event.allDay && end === firstDay && localTime(event.endAt) === "00:00" && new Date(event.endAt).getTime() > new Date(event.startAt).getTime();
      return start < nextDay && end >= firstDay && !endsAtFirstMidnight;
    });
  }, [visibleEvents, monthString, month]);
  const load = useCallback(async () => {
    const requestId = ++eventLoadId.current;
    const first = new Date(month.getFullYear(), month.getMonth(), 1);
    const offset = (first.getDay() + 6) % 7;
    const from = new Date(month.getFullYear(), month.getMonth(), 1 - offset).toISOString();
    const to = new Date(month.getFullYear(), month.getMonth(), 43 - offset).toISOString();
    try { const result = await api<{ events: EventItem[] }>(`/teams/${team.id}/events?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`); if (eventLoadId.current === requestId) setEvents(result.events); }
    catch (cause) { if (eventLoadId.current === requestId) notify(cause instanceof Error ? cause.message : "일정을 불러오지 못했습니다."); }
    finally { if (eventLoadId.current === requestId) { setLoading(false); onRefreshComplete?.(); } }
  }, [team.id, month, notify, onRefreshComplete]);
  useEffect(() => {
    const timer = window.setTimeout(() => { void load(); }, 0);
    return () => window.clearTimeout(timer);
  }, [load]);

  useEffect(() => {
    if (lastRefreshToken.current === refreshToken) return;
    lastRefreshToken.current = refreshToken;
    void load();
  }, [refreshToken, load]);

  useEffect(() => {
    if (!focusEventId) return;
    const controller = new AbortController();
    void api<{ event: EventItem }>(`/teams/${team.id}/events/${encodeURIComponent(focusEventId)}`, { signal: controller.signal })
      .then(({ event }) => {
        if (controller.signal.aborted) return;
        const day = eventDate(event.startAt, event.allDay);
        const date = dateFromKey(day);
        focusDayAfterSearch.current = day;
        setMonth(new Date(date.getFullYear(), date.getMonth(), 1));
        setSelected(day);
        setDetail(event);
      })
      .catch(cause => { if (!controller.signal.aborted) notify(cause instanceof Error ? cause.message : "일정을 찾을 수 없습니다."); });
    return () => controller.abort();
  }, [team.id, focusEventId, notify]);

  useEffect(() => {
    if (!openDay) return;
    const controller = new AbortController();
    const { from, to } = dayBounds(openDay);
    void api<{ photos: Photo[] }>(`/teams/${team.id}/photos?day=${encodeURIComponent(openDay)}&from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`, { signal: controller.signal })
      .then(result => { if (!controller.signal.aborted) setDayPhotos(result.photos); })
      .catch(cause => { if (!controller.signal.aborted) setPhotosError(cause instanceof Error ? cause.message : "사진을 불러오지 못했습니다."); })
      .finally(() => { if (!controller.signal.aborted) setPhotosLoading(false); });
    return () => controller.abort();
  }, [openDay, team.id, photoRequestVersion]);

  useEffect(() => {
    if (!openDay) return;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = previousOverflow;
      originButton.current?.focus({ preventScroll: true });
    };
  }, [openDay]);

  useLayoutEffect(() => {
    if (!openDay || !folderRef.current) return;
    folderCloseRef.current?.focus({ preventScroll: true });
    if (!originRect.current || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const folder = folderRef.current;
    const transform = folderTransform(originRect.current, folder.getBoundingClientRect());
    folderAnimation.current = folder.animate([
      { transform, opacity: 0.78, borderRadius: "12px" },
      { transform: "translate(0, 0) scale(1)", opacity: 1, borderRadius: "24px" },
    ], { duration: 440, easing: "cubic-bezier(.22, 1, .36, 1)" });
    return () => folderAnimation.current?.cancel();
  }, [openDay]);

  const monthCells = useMemo(() => { const first = new Date(month.getFullYear(), month.getMonth(), 1); const offset = (first.getDay() + 6) % 7; return Array.from({ length: 42 }, (_, index) => new Date(month.getFullYear(), month.getMonth(), index - offset + 1)); }, [month]);
  const weekCells = useMemo(() => {
    const date = dateFromKey(selected);
    const first = new Date(date.getFullYear(), date.getMonth(), date.getDate() - (date.getDay() + 6) % 7);
    return Array.from({ length: 7 }, (_, index) => new Date(first.getFullYear(), first.getMonth(), first.getDate() + index));
  }, [selected]);
  const cells = period === "week" ? weekCells : monthCells;
  const photoGridStart = dateKey(cells[0]);
  const lastPhotoGridDay = cells[cells.length - 1];
  const photoGridEnd = dateKey(new Date(lastPhotoGridDay.getFullYear(), lastPhotoGridDay.getMonth(), lastPhotoGridDay.getDate() + 1));
  const photoGridRange = useMemo(() => {
    return { start: photoGridStart, end: photoGridEnd, from: dateFromKey(photoGridStart).toISOString(), to: dateFromKey(photoGridEnd).toISOString() };
  }, [photoGridStart, photoGridEnd]);
  const photoGridKey = `${team.id}:${photoGridRange.start}:${photoGridRange.end}`;
  useEffect(() => {
    const controller = new AbortController();
    const query = new URLSearchParams({
      from: photoGridRange.from,
      to: photoGridRange.to,
      calendarFrom: photoGridRange.start,
      calendarTo: photoGridRange.end,
    });
    void api<{ photos: Photo[] }>(`/teams/${team.id}/photos?${query}`, { signal: controller.signal })
      .then(({ photos }) => { if (!controller.signal.aborted) setPhotoGridSnapshot({ key: photoGridKey, photos }); })
      .catch(cause => {
        if (controller.signal.aborted) return;
        setPhotoGridSnapshot({ key: photoGridKey, photos: [] });
        notify(cause instanceof Error ? cause.message : "캘린더 사진을 불러오지 못했습니다.");
      });
    return () => controller.abort();
  }, [team.id, photoGridRange, photoGridKey, photoRequestVersion, refreshToken, notify]);
  const calendarPhotosByDay = useMemo(() => {
    const grouped = new Map<string, Photo[]>();
    if (photoGridSnapshot?.key !== photoGridKey) return grouped;
    for (const photo of photoGridSnapshot.photos) {
      const day = photo.calendarDate ?? localDate(photo.createdAt);
      if (day < photoGridRange.start || day >= photoGridRange.end) continue;
      const existing = grouped.get(day);
      if (existing) existing.push(photo);
      else grouped.set(day, [photo]);
    }
    return grouped;
  }, [photoGridSnapshot, photoGridKey, photoGridRange]);
  const weeks = useMemo(() => Array.from({ length: cells.length / 7 }, (_, index) => {
    const days = cells.slice(index * 7, index * 7 + 7);
    return { days, ...buildWeekBars(days, visibleEvents) };
  }), [cells, visibleEvents]);
  const maxLaneCount = Math.max(0, ...weeks.map(week => week.laneCount));

  useLayoutEffect(() => {
    const day = focusDayAfterSearch.current;
    if (!day) return;
    const target = calendarGridRef.current?.querySelector<HTMLButtonElement>(`[data-calendar-day="${day}"]`);
    if (!target) return;
    target.scrollIntoView({ behavior: "smooth", block: "nearest" });
    focusDayAfterSearch.current = null;
  }, [selected, monthString, period, detail]);
  const onDay = (day: string) => visibleEvents.filter(event => {
    const { start, end } = eventDisplayRange(event);
    return day >= start && day <= end;
  }).sort((a, b) => +new Date(a.startAt) - +new Date(b.startAt));

  function showDay(day: string, target: HTMLButtonElement) {
    originRect.current = target.getBoundingClientRect();
    originButton.current = target;
    setSelected(day);
    setPhotoPreview(null);
    if (lastPhotoDay.current !== day) {
      setDayPhotos([]);
      setPhotoUploadError("");
      lastPhotoDay.current = day;
    }
    setPhotosError("");
    setPhotosLoading(true);
    setOpenDay(day);
  }

  const closeDay = useCallback(() => {
    if (!openDay || isClosing.current) return;
    const folder = folderRef.current;
    const origin = originRect.current;
    if (!folder || !origin || window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      setOpenDay(null);
      return;
    }
    isClosing.current = true;
    folderAnimation.current?.finish();
    const transform = folderTransform(origin, folder.getBoundingClientRect());
    const animation = folder.animate([
      { transform: "translate(0, 0) scale(1)", opacity: 1, borderRadius: "24px" },
      { transform, opacity: 0.65, borderRadius: "12px" },
    ], { duration: 270, easing: "cubic-bezier(.4, 0, .8, .2)", fill: "forwards" });
    folder.parentElement?.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 270, fill: "forwards" });
    animation.onfinish = () => { isClosing.current = false; setOpenDay(null); };
  }, [openDay]);

  useEffect(() => {
    if (!openDay) return;
    const onEscape = (event: KeyboardEvent) => {
      if (event.key === "Tab" && !photoPreview && !form && !detail) {
        const focusable = Array.from(folderRef.current?.querySelectorAll<HTMLElement>("button:not([disabled]), a[href], input:not([disabled]), select:not([disabled]), textarea:not([disabled])") ?? []);
        if (focusable.length) {
          const first = focusable[0], last = focusable[focusable.length - 1];
          if (!folderRef.current?.contains(document.activeElement)) { event.preventDefault(); (event.shiftKey ? last : first).focus(); }
          else if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
          else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
        }
      }
      if (event.key === "Escape") {
        if (photoPreview) setPhotoPreview(null);
        else if (form) setForm(null);
        else if (detail) setDetail(null);
        else closeDay();
      }
    };
    document.addEventListener("keydown", onEscape);
    return () => document.removeEventListener("keydown", onEscape);
  }, [openDay, photoPreview, form, detail, closeDay]);

  function movePeriod(direction: number) {
    setSlideDirection(direction > 0 ? "next" : "previous");
    setSlideVersion(version => version + 1);
    if (period === "week") {
      const current = dateFromKey(selected);
      const nextDay = new Date(current.getFullYear(), current.getMonth(), current.getDate() + direction * 7);
      const nextMonth = new Date(nextDay.getFullYear(), nextDay.getMonth(), 1);
      if (dateKey(nextMonth).slice(0, 7) !== monthString) setLoading(true);
      setMonth(nextMonth);
      setSelected(dateKey(nextDay));
    } else {
      const next = new Date(month.getFullYear(), month.getMonth() + direction, 1);
      setLoading(true);
      setMonth(next);
      setSelected(dateKey(next));
    }
    setAuthorFilter("");
  }
  function openSearchResult(event: EventItem) {
    const day = eventDate(event.startAt, event.allDay);
    const target = dateFromKey(day);
    focusDayAfterSearch.current = day;
    setSlideDirection(null);
    setMonth(new Date(target.getFullYear(), target.getMonth(), 1));
    setSelected(day);
    setDetail(event);
  }
  function onCalendarTouchStart(event: ReactTouchEvent<HTMLDivElement>) {
    if (event.touches.length !== 1) return;
    touchStart.current = { x: event.touches[0].clientX, y: event.touches[0].clientY, vertical: false };
  }
  function onCalendarTouchMove(event: ReactTouchEvent<HTMLDivElement>) {
    const start = touchStart.current;
    if (!start || event.touches.length !== 1) return;
    const dx = event.touches[0].clientX - start.x;
    const dy = event.touches[0].clientY - start.y;
    if (Math.abs(dy) > 18 && Math.abs(dy) > Math.abs(dx) * 1.15) start.vertical = true;
  }
  function onCalendarTouchEnd(event: ReactTouchEvent<HTMLDivElement>) {
    const start = touchStart.current;
    touchStart.current = null;
    if (!start || start.vertical || event.changedTouches.length !== 1) return;
    const dx = event.changedTouches[0].clientX - start.x;
    const dy = event.changedTouches[0].clientY - start.y;
    if (Math.abs(dx) < 56 || Math.abs(dx) < Math.abs(dy) * 1.35) return;
    suppressClickUntil.current = Date.now() + 450;
    movePeriod(dx < 0 ? 1 : -1);
  }
  function openNew() { setEditing(null); setForm(blank(selected)); setError(""); }
  function openEdit(event: EventItem) { setDetail(null); setEditing(event); setForm(formFrom(event)); setError(""); }
  async function addDayPhotos(event: ChangeEvent<HTMLInputElement>) {
    const files = Array.from(event.target.files ?? []);
    event.target.value = "";
    if (!files.length || !openDay || photoUploading) return;
    const day = openDay;
    setPhotoUploadError("");
    setPhotoUploading(true);
    try {
      const uploaded = await uploadPhotoFiles(team.id, files, day);
      if (lastPhotoDay.current === day) {
        setDayPhotos(current => [...uploaded, ...current.filter(photo => !uploaded.some(item => item.id === photo.id))]);
        setPhotosError("");
        setPhotosLoading(true);
      }
      setPhotoGridSnapshot(current => current?.key === photoGridKey
        ? { ...current, photos: [...uploaded, ...current.photos.filter(photo => !uploaded.some(item => item.id === photo.id))] }
        : current);
      setPhotoRequestVersion(version => version + 1);
      notify(`${uploaded.length}장의 사진을 ${day}에 추가했습니다.`);
    } catch (cause) {
      if (lastPhotoDay.current === day) setPhotoUploadError(cause instanceof Error ? cause.message : "사진을 올리지 못했습니다. 다시 시도해주세요.");
    } finally { setPhotoUploading(false); }
  }
  async function chooseCalendarCover(photo: Photo) {
    if (!openDay || settingCoverId || photo.isCalendarCover) return;
    const day = openDay;
    setSettingCoverId(photo.id);
    try {
      await api(`/teams/${team.id}/photos/${encodeURIComponent(photo.id)}/calendar-cover`, json("PUT", {
        day, offsetMinutes: new Date(photo.createdAt).getTimezoneOffset(),
      }));
      const markCover = (item: Photo) => (item.calendarDate ?? localDate(item.createdAt)) === day
        ? { ...item, calendarDate: item.id === photo.id ? day : item.calendarDate, isCalendarCover: item.id === photo.id }
        : item;
      setDayPhotos(current => current.map(markCover));
      setPhotoGridSnapshot(current => current ? { ...current, photos: current.photos.map(markCover) } : current);
      setPhotoRequestVersion(version => version + 1);
      notify("캘린더 대표 사진을 변경했습니다.");
    } catch (cause) {
      notify(cause instanceof Error ? cause.message : "대표 사진을 설정하지 못했습니다.");
    } finally {
      setSettingCoverId(null);
    }
  }
  async function save(event: FormEvent) {
    event.preventDefault(); if (!form) return;
    setError("");
    if (!form.title.trim()) return setError("제목을 입력해주세요.");
    if (!form.startDate || !form.endDate || (!form.allDay && (!form.startTime || !form.endTime))) return setError("시작과 종료 날짜·시간을 모두 입력해주세요.");
    const start = new Date(`${form.startDate}T${form.allDay ? "00:00" : form.startTime}:00`);
    const end = new Date(`${form.endDate}T${form.allDay ? "23:59" : form.endTime}:00`);
    if (!(start <= end)) return setError("종료일시는 시작일시보다 늦어야 합니다.");
    setBusy(true);
    try {
      await api(`/teams/${team.id}/events${editing ? `/${editing.id}` : ""}`, json(editing ? "PATCH" : "POST", { title: form.title.trim(), content: form.content.trim(), category: form.category, startAt: form.allDay ? form.startDate : start.toISOString(), endAt: form.allDay ? form.endDate : end.toISOString(), allDay: form.allDay, startReminderMinutes: form.allDay ? null : form.startReminderMinutes, notifyAtEnd: form.allDay ? false : form.notifyAtEnd, recurrence: form.recurrence, timezoneOffsetMinutes: start.getTimezoneOffset() }));
      if (!editing && openDay) { setSearchText(""); setAuthorFilter(""); setCategoryFilter(""); }
      setForm(null); setEditing(null); setLoading(true); await load(); notify(editing ? "일정을 수정했습니다." : "일정을 등록했습니다.");
    } catch (cause) { setError(cause instanceof Error ? cause.message : "일정을 저장하지 못했습니다."); }
    finally { setBusy(false); }
  }
  async function remove(event: EventItem) {
    if (!window.confirm(event.recurrence && event.recurrence !== "none" ? `‘${event.title}’ 반복 일정을 삭제할까요? 모든 반복이 함께 삭제됩니다.` : `‘${event.title}’ 일정을 삭제할까요?`)) return;
    setBusy(true);
    try { await api(`/teams/${team.id}/events/${event.id}`, json("DELETE")); setDetail(null); setLoading(true); await load(); notify("일정을 삭제했습니다."); }
    catch (cause) { notify(cause instanceof Error ? cause.message : "일정을 삭제하지 못했습니다."); }
    finally { setBusy(false); }
  }

  return <div className="page-content calendar-page"><div className="page-heading"><div><span className="eyebrow">TEAM CALENDAR</span><h1>공유 캘린더</h1><p>{team.name}의 함께할 일정을 확인하고 계획하세요.</p></div><button className="primary-button" onClick={openNew}><Plus size={18} /> 일정 만들기</button></div>
    <div className="calendar-layout">
      <section className="surface-card calendar-card">
        <div className="calendar-toolbar">
          <div><span className="eyebrow">{period === "month" ? "MONTHLY VIEW" : "WEEKLY VIEW"}</span><h2 aria-live="polite">{month.getFullYear()}년 {month.getMonth() + 1}월</h2></div>
          <div className="calendar-controls">
            <button className="secondary-button small" onClick={() => { const now = new Date(); if (`${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}` !== monthString) setLoading(true); setMonth(new Date(now.getFullYear(), now.getMonth(), 1)); setSelected(dateKey(now)); setSlideDirection(null); setAuthorFilter(""); }}>오늘</button>
            <button className="icon-button outlined" aria-label={period === "month" ? "이전 달" : "이전 주"} onClick={() => movePeriod(-1)}><ChevronLeft size={19} /></button>
            <button className="icon-button outlined" aria-label={period === "month" ? "다음 달" : "다음 주"} onClick={() => movePeriod(1)}><ChevronRight size={19} /></button>
          </div>
        </div>
        <div className="calendar-tools-row"><div className="calendar-period-switch" role="group" aria-label="캘린더 보기 방식">
          <button type="button" aria-pressed={period === "month"} onClick={() => { setPeriod("month"); setSlideDirection(null); }}>월간</button>
          <button type="button" aria-pressed={period === "week"} onClick={() => { setPeriod("week"); setSlideDirection(null); }}>주간</button>
        </div><button type="button" className="calendar-filter-toggle" aria-expanded={filtersOpen} aria-controls="calendar-search-panel" onClick={() => setFiltersOpen(open => !open)}><Search size={15} /> 검색·필터{activeFilters ? " 적용 중" : ""}</button></div>
        <div id="calendar-search-panel" className="calendar-search" aria-label="이 달의 일정 검색과 필터" hidden={!filtersOpen}>
          <label className="calendar-search-input"><Search size={16} aria-hidden="true" /><span className="sr-only">일정 제목 또는 내용 검색</span><input type="search" maxLength={100} placeholder="이 달의 일정 제목·내용 검색" value={searchText} onChange={event => setSearchText(event.target.value)} /></label>
          <div className="calendar-filters">
            <label><span>작성자</span><select aria-label="작성자 필터" value={authorFilter} onChange={event => setAuthorFilter(event.target.value)}><option value="">전체</option>{authors.map(([id, nickname]) => <option key={id} value={id}>{nickname}</option>)}</select></label>
            <label><span>카테고리</span><select aria-label="카테고리 필터" value={categoryFilter} onChange={event => setCategoryFilter(event.target.value)}><option value="">전체</option>{EVENT_CATEGORIES.map(category => <option key={category} value={category}>{EVENT_CATEGORY_LABELS[category]} · {EVENT_COLOR_LABELS[EVENT_CATEGORY_COLORS[category]]}</option>)}</select></label>
            {activeFilters && <button type="button" className="calendar-filter-reset" onClick={() => { setSearchText(""); setAuthorFilter(""); setCategoryFilter(""); }}>초기화</button>}
          </div>
        </div>
        <div key={`${period}-${period === "month" ? monthString : dateKey(weekCells[0])}-${slideVersion}`} ref={calendarGridRef}
          className={`calendar-grid calendar-grid-swipe ${slideDirection ? `calendar-grid-slide-${slideDirection}` : ""}`}
          onTouchStart={onCalendarTouchStart} onTouchMove={onCalendarTouchMove} onTouchEnd={onCalendarTouchEnd}
          onTouchCancel={() => { touchStart.current = null; }}>
          {['월', '화', '수', '목', '금', '토', '일'].map((day, index) => <div key={day} className={`weekday ${index > 4 ? 'weekend' : ''}`}>{day}</div>)}
          {weeks.map(week => <div key={dateKey(week.days[0])} className="calendar-week" style={{ "--week-bar-space-desktop": `${maxLaneCount * DESKTOP_BAR_LANE_STEP}px`, "--week-bar-space-mobile": `${maxLaneCount * MOBILE_BAR_LANE_STEP}px` } as CSSProperties}>
            {week.days.map(date => {
              const key = dateKey(date);
              const dayEvents = onDay(key);
              const dayPreviewPhotos = calendarPhotosByDay.get(key) ?? [];
              const coverPhoto = dayPreviewPhotos.find(photo => photo.isCalendarCover) ?? dayPreviewPhotos[0];
              const singleDayEvents = dayEvents.filter(item => {
                const { start, end } = eventDisplayRange(item);
                return start === end;
              });
              const outsideMonth = date.getMonth() !== month.getMonth();
              return <button key={key} data-calendar-day={key} className={`day-cell ${outsideMonth ? "outside" : ""} ${key === selected ? "selected" : ""} ${key === today() ? "today" : ""} ${dayPreviewPhotos.length > 0 ? "has-photo" : ""}`}
                aria-label={`${formatDate(`${key}T12:00:00`, { year: "numeric", month: "long", day: "numeric", weekday: "long" })}, 일정 ${dayEvents.length}개, 사진 ${dayPreviewPhotos.length}장`}
                aria-haspopup="dialog" aria-expanded={openDay === key}
                onClick={(event: MouseEvent<HTMLButtonElement>) => { if (Date.now() < suppressClickUntil.current) return; showDay(key, event.currentTarget); }}>
                <span className="day-number">{date.getDate()}</span>
                <span className="day-events">{singleDayEvents.map(item => <span key={eventKey(item)} className={`day-event event-color-${EVENT_CATEGORY_COLORS[item.category]}`} title={item.title}>{item.title}</span>)}</span>
                {coverPhoto && <span className="calendar-day-photos" aria-hidden="true"><img key={coverPhoto.id} src={coverPhoto.thumbnailUrl} alt="" width={96} height={72} loading="lazy" onError={event => { event.currentTarget.hidden = true; }} /><span className="calendar-day-photo-count">{dayPreviewPhotos.length > 1 ? `+${dayPreviewPhotos.length - 1}` : "1장"}</span></span>}
              </button>;
            })}
            {week.bars.map(bar => <button key={eventKey(bar.event)} type="button"
              data-calendar-event-bar={bar.event.id}
              className={`calendar-week-bar event-color-${EVENT_CATEGORY_COLORS[bar.event.category]} ${bar.startsBefore ? "starts-before" : ""} ${bar.continuesAfter ? "continues-after" : ""}`}
              style={{ left: `calc(${bar.startIndex * 100 / 7}% + 3px)`, width: `calc(${(bar.endIndex - bar.startIndex + 1) * 100 / 7}% - 6px)`, "--bar-top-desktop": `${36 + bar.lane * DESKTOP_BAR_LANE_STEP}px`, "--bar-top-mobile": `${28 + bar.lane * MOBILE_BAR_LANE_STEP}px` } as CSSProperties}
              title={bar.event.title} aria-label={`${bar.event.title}, 여러 날 일정 상세 보기`}
              onClick={() => { if (Date.now() < suppressClickUntil.current) return; setSelected(dateKey(week.days[bar.startIndex])); setDetail(bar.event); }}>
              {bar.event.title}
            </button>)}
          </div>)}
        </div>
        {activeFilters && <section className="calendar-results" aria-label="검색 결과"><div className="calendar-results-heading"><strong>{month.getMonth() + 1}월 검색 결과</strong><span>{monthResults.length}개</span></div>{monthResults.length ? <div className="calendar-results-list">{monthResults.map(event => <button key={eventKey(event)} type="button" onClick={() => openSearchResult(event)}><span className={`calendar-result-color event-color-${EVENT_CATEGORY_COLORS[event.category]}`} /><span><strong>{event.title}</strong><small>{eventDate(event.startAt, event.allDay)} · {EVENT_CATEGORY_LABELS[event.category]} · {event.authorNickname}</small></span></button>)}</div> : <p>조건에 맞는 일정이 없습니다.</p>}</section>}
      </section>
    </div>
    {openDay && typeof document !== "undefined" && createPortal(
      <div className="day-folder-overlay" onMouseDown={event => { if (event.target === event.currentTarget) closeDay(); }}>
        <div ref={folderRef} className="day-folder" role="dialog" aria-modal="true" aria-labelledby="day-folder-title">
          <header className="day-folder-header">
            <div><span className="eyebrow">SHARED DAY</span><h2 id="day-folder-title">{formatDate(`${openDay}T12:00:00`, { year: "numeric", month: "long", day: "numeric", weekday: "long" })}</h2><p>이날 함께 공유한 사진과 일정</p></div>
            <button ref={folderCloseRef} type="button" className="day-folder-close" aria-label="날짜 화면 닫기" onClick={closeDay}><X size={20} /></button>
          </header>
          <div className="day-folder-scroll">
            <section className="day-folder-section day-folder-photos" aria-labelledby="day-photos-title">
              <div className="day-folder-section-head"><div><span className="day-folder-section-icon"><ImageIcon size={18} /></span><h3 id="day-photos-title">공유된 사진</h3></div><div className="day-folder-section-actions"><Pill>{dayPhotos.length}장</Pill><button type="button" className="secondary-button small" disabled={photoUploading} onClick={() => photoInputRef.current?.click()}><ImagePlus size={15} /> {photoUploading ? "업로드 중..." : "사진 추가"}</button><input ref={photoInputRef} className="sr-only" type="file" accept={PHOTO_ACCEPT} multiple tabIndex={-1} aria-label="선택한 날짜에 올릴 사진" onChange={addDayPhotos} /></div></div>
              {photoUploadError && <p className="form-error day-folder-upload-error" role="alert">{photoUploadError}</p>}
              {photosLoading ? <Loading /> : photosError ? <div className="day-folder-empty"><ImageIcon size={24} /><p>{photosError}</p><button className="secondary-button small" onClick={() => { setPhotosError(""); setPhotosLoading(true); setPhotoRequestVersion(version => version + 1); }}>다시 시도</button></div> : dayPhotos.length ?
                <div className="day-folder-photo-grid">{dayPhotos.map(photo => <div key={photo.id} className="day-folder-photo-item"><button className="day-folder-photo" onClick={() => setPhotoPreview(photo)} aria-label={`${photo.uploaderNickname}님이 ${localTime(photo.createdAt)}에 올린 사진 보기`}><img src={photo.thumbnailUrl} alt={`${photo.uploaderNickname}님이 올린 사진`} loading="lazy" /><span><UserRound size={12} /> {photo.uploaderNickname} · {localTime(photo.createdAt)}</span></button><button type="button" className={`day-folder-cover-button ${photo.isCalendarCover ? "is-selected" : ""}`} aria-pressed={photo.isCalendarCover} disabled={Boolean(settingCoverId)} onClick={() => void chooseCalendarCover(photo)}><Star size={12} fill={photo.isCalendarCover ? "currentColor" : "none"} /> {photo.isCalendarCover ? "대표 사진" : settingCoverId === photo.id ? "설정 중" : "대표로 설정"}</button></div>)}</div> :
                <div className="day-folder-empty"><ImageIcon size={24} /><p>이날 공유된 사진이 없어요.</p></div>}
            </section>
            <section className="day-folder-section day-folder-events" aria-labelledby="day-events-title">
              <div className="day-folder-section-head"><div><span className="day-folder-section-icon"><CalendarDays size={18} /></span><h3 id="day-events-title">일정</h3></div><div className="day-folder-section-actions"><Pill>{onDay(openDay).length}개</Pill><button type="button" className="secondary-button small" onClick={openNew}><Plus size={15} /> 일정 추가</button></div></div>
               {loading ? <Loading /> : onDay(openDay).length ? <div className="day-list">{onDay(openDay).map(event => <button key={eventKey(event)} className="day-list-item" onClick={() => setDetail(event)}><span className={`event-line event-color-${EVENT_CATEGORY_COLORS[event.category]}`} /><span><strong>{event.title}</strong><small>{EVENT_CATEGORY_LABELS[event.category]} · {EVENT_COLOR_LABELS[EVENT_CATEGORY_COLORS[event.category]]}</small><small><Clock3 size={13} /> {event.allDay ? "종일" : `${localTime(event.startAt)}–${localTime(event.endAt)}`}{event.recurrence && event.recurrence !== "none" ? ` · ${EVENT_RECURRENCE_LABELS[event.recurrence]} 반복` : ""}</small><small><UserRound size={13} /> {event.authorNickname}</small></span></button>)}</div> : <Empty icon={<CalendarDays size={26} />} title={activeFilters ? "조건에 맞는 일정이 없어요" : "이 날의 일정이 없어요"} text={activeFilters ? "필터를 바꾸거나 초기화해 보세요." : "새 일정을 추가해 팀원들과 공유하세요."} />}
            </section>
          </div>
        </div>
      </div>, document.body)}
    {photoPreview && <Modal title="공유된 사진" wide onClose={() => setPhotoPreview(null)}><div className="day-photo-preview"><img src={photoPreview.imageUrl} alt={`${photoPreview.uploaderNickname}님이 올린 사진`} /><div><UserRound size={15} /> {photoPreview.uploaderNickname} · {formatDate(photoPreview.createdAt, { year: "numeric", month: "long", day: "numeric", hour: "2-digit", minute: "2-digit" })}</div></div></Modal>}
    {form && <Modal title={editing ? "일정 수정" : "새 일정 만들기"} onClose={() => setForm(null)}>
      <form className="form-stack modal-form" onSubmit={save}>
        <label className="field-label">제목<input required maxLength={100} placeholder="어떤 일정인가요?" value={form.title} onChange={e => setForm({ ...form, title: e.target.value })} /></label>
        <label className="field-label">내용<textarea maxLength={2000} rows={3} placeholder="팀원에게 공유할 내용을 적어주세요" value={form.content} onChange={e => setForm({ ...form, content: e.target.value })} /></label>
        <label className="field-label">카테고리<select value={form.category} onChange={e => setForm({ ...form, category: e.target.value as EventCategory })}>{EVENT_CATEGORIES.map(category => <option key={category} value={category}>{EVENT_CATEGORY_LABELS[category]} · {EVENT_COLOR_LABELS[EVENT_CATEGORY_COLORS[category]]}</option>)}</select></label>
        <div className={`event-color-preview event-color-${EVENT_CATEGORY_COLORS[form.category]}`} aria-live="polite">{EVENT_CATEGORY_LABELS[form.category]} · {EVENT_COLOR_LABELS[EVENT_CATEGORY_COLORS[form.category]]} · 카테고리 고정 색상</div>
        <label className="field-label">반복<select value={form.recurrence} onChange={e => setForm({ ...form, recurrence: e.target.value as EventRecurrence })}>{EVENT_RECURRENCES.map(item => <option key={item} value={item}>{EVENT_RECURRENCE_LABELS[item]}</option>)}</select></label>
        {editing?.recurrence && editing.recurrence !== "none" && <p className="event-reminder-note">반복 일정을 수정하면 모든 반복에 함께 적용돼요.</p>}
        <label className="toggle-row"><span>종일 일정</span><input type="checkbox" checked={form.allDay} onChange={e => setForm({ ...form, allDay: e.target.checked })} /></label>
        <div className="form-pair"><label className="field-label">시작 날짜<input type="date" required value={form.startDate} onChange={e => setForm({ ...form, startDate: e.target.value })} /></label>{!form.allDay && <label className="field-label">시작 시간<input type="time" required value={form.startTime} onChange={e => setForm({ ...form, startTime: e.target.value })} /></label>}</div>
        <div className="form-pair"><label className="field-label">종료 날짜<input type="date" required value={form.endDate} onChange={e => setForm({ ...form, endDate: e.target.value })} /></label>{!form.allDay && <label className="field-label">종료 시간<input type="time" required value={form.endTime} onChange={e => setForm({ ...form, endTime: e.target.value })} /></label>}</div>
        {form.allDay ? <p className="event-reminder-note">종일 일정은 시간이 지정되지 않아 알림을 설정할 수 없어요.</p> : <div className="event-reminder-fields"><label className="field-label">시작 알림<select value={form.startReminderMinutes === null ? "none" : String(form.startReminderMinutes)} onChange={e => setForm({ ...form, startReminderMinutes: e.target.value === "none" ? null : Number(e.target.value) as ReminderMinutes })}><option value="none">없음</option><option value="0">시작 시간에</option><option value="10">10분 전</option><option value="30">30분 전</option></select></label><label className="toggle-row"><span>종료 시간에도 알림</span><input type="checkbox" checked={form.notifyAtEnd} onChange={e => setForm({ ...form, notifyAtEnd: e.target.checked })} /></label></div>}
        {error && <p className="form-error" role="alert">{error}</p>}
        <div className="modal-actions"><button type="button" className="secondary-button" onClick={() => setForm(null)}>취소</button><button className="primary-button" disabled={busy}>{busy ? "저장 중..." : editing ? "수정하기" : "일정 등록"}</button></div>
      </form>
    </Modal>}
    {detail && <Modal title="일정 상세" onClose={() => setDetail(null)}><div className="event-detail"><span className={`event-detail-category event-color-${EVENT_CATEGORY_COLORS[detail.category]}`}>{EVENT_CATEGORY_LABELS[detail.category]} · {EVENT_COLOR_LABELS[EVENT_CATEGORY_COLORS[detail.category]]}</span><Pill>{detail.allDay ? "종일 일정" : "팀 일정"}</Pill>{detail.recurrence && detail.recurrence !== "none" && <Pill tone="peach"><Repeat size={12} /> {EVENT_RECURRENCE_LABELS[detail.recurrence]} 반복</Pill>}<h3>{detail.title}</h3><p>{detail.content || "작성된 내용이 없습니다."}</p><div className="detail-facts"><div><CalendarDays size={17} /><span>{formatDate(detail.allDay ? `${detail.startAt.slice(0, 10)}T12:00:00` : detail.startAt, { year: "numeric", month: "long", day: "numeric" })}{detail.allDay ? "" : ` ${localTime(detail.startAt)}`}<br />~ {formatDate(detail.allDay ? `${detail.endAt.slice(0, 10)}T12:00:00` : detail.endAt, { year: "numeric", month: "long", day: "numeric" })}{detail.allDay ? "" : ` ${localTime(detail.endAt)}`}</span></div><div><UserRound size={17} /><span>작성자 {detail.authorNickname}</span></div></div>{eventTakesRsvp(detail) && <EventRsvp key={`rsvp-${eventKey(detail)}`} team={team} event={detail} notify={notify} />}<EventPhotos key={detail.id} team={team} event={detail} user={user} day={(() => { const { start, end } = eventDisplayRange(detail); return selected >= start && selected <= end ? selected : start; })()} notify={notify} onChanged={() => setPhotoRequestVersion(version => version + 1)} /><EventBoard key={`board-${detail.id}`} team={team} event={detail} user={user} notify={notify} />{(detail.userId === user.id || team.role === "OWNER") && <div className="modal-actions"><button className="danger-button" disabled={busy} onClick={() => remove(detail)}><Trash2 size={16} /> 삭제</button>{detail.userId === user.id && <button className="primary-button" onClick={() => openEdit(detail)}><Edit3 size={16} /> 수정</button>}</div>}</div></Modal>}
  </div>;
}
