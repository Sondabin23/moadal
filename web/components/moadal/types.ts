import type { EventCategory, EventColor, EventRecurrence } from "@/lib/calendar-options";

export type User = { id: string; email: string; username?: string | null; nickname: string; isAdmin?: boolean; hasPassword: boolean; passwordChangeRequired?: boolean };
export type Team = { id: string; name: string; inviteCode: string | null; canInvite: boolean; teamNickname: string | null; isDefault?: boolean; ownerId: string; role: "OWNER" | "MEMBER"; createdAt: string | number };
export type Member = { id?: string; userId: string; nickname: string; teamNickname: string | null; role: "OWNER" | "MEMBER"; canInvite: boolean; joinedAt?: string | number };
export type JoinRequest = { id: string; teamId: string; teamName: string; status: "PENDING" | "REJECTED"; createdAt: string | number };
export type OwnerJoinRequest = { id: string; userId: string; nickname: string; createdAt: string | number };
export type EventItem = { id: string; teamId: string; userId: string; title: string; content: string; category: EventCategory; color: EventColor; startAt: string; endAt: string; allDay: boolean; authorNickname: string; createdAt: string; updatedAt: string; recurrence?: EventRecurrence; seriesStartAt?: string; seriesEndAt?: string; occurrenceKey?: string };
export type Photo = { id: string; teamId: string; userId: string; uploaderNickname: string; fileSize: number; fileType: string; calendarDate: string | null; isCalendarCover: boolean; eventId?: string | null; createdAt: string; imageUrl: string; thumbnailUrl: string; commentCount?: number };
export type Comment = { id: string; teamId: string; photoId: string; userId: string; authorNickname: string; content: string; createdAt: string; updatedAt: string };
export type MemoryEvent = { id: string; title: string; category: EventCategory; allDay: boolean; startAt: string; endAt: string; authorNickname: string };
export type MemoryGroup = { yearsAgo: number; date: string; photos: Photo[]; events: MemoryEvent[] };
export type View = "home" | "calendar" | "album" | "memories" | "announcements" | "team" | "profile" | "admin";
export type ReactionKind = "heart" | "like" | "laugh" | "wow" | "touched";
export type ReactionSummary = { counts: Record<ReactionKind, number>; mine: ReactionKind | null; people: { kind: ReactionKind; nickname: string }[] };
export type YearbookEvent = { id: string; title: string; category: EventCategory; allDay: boolean; startAt: string; endAt: string; authorNickname: string; recurring: boolean; photoCount: number; cover: Photo | null };
export type YearbookMonth = { month: number; photoCount: number; eventCount: number; cover: Photo | null };
export type Yearbook = {
  years: number[];
  year: number | null;
  summary: { photoCount: number; eventCount: number; tripCount: number; meetingCount: number; anniversaryCount: number; busiestMonth: number | null; contributors: { nickname: string; photoCount: number }[] } | null;
  months: YearbookMonth[];
  highlights: YearbookEvent[];
};
export type TeamUsage = { photoCount: number; bytes: number; members: { userId: string; nickname: string; isMember: boolean; photoCount: number; bytes: number }[] };
