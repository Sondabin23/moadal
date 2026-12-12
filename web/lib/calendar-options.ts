export const EVENT_CATEGORIES = ["general", "meeting", "trip", "anniversary", "other"] as const;
export type EventCategory = (typeof EVENT_CATEGORIES)[number];

export const EVENT_COLORS = ["green", "peach", "lavender", "blue", "rose"] as const;
export type EventColor = (typeof EVENT_COLORS)[number];

export const EVENT_CATEGORY_COLORS: Record<EventCategory, EventColor> = {
  general: "green",
  meeting: "peach",
  trip: "blue",
  anniversary: "rose",
  other: "lavender",
};

export const EVENT_COLOR_CATEGORIES: Record<EventColor, EventCategory> = {
  green: "general",
  peach: "meeting",
  lavender: "other",
  blue: "trip",
  rose: "anniversary",
};

export const EVENT_CATEGORY_LABELS: Record<EventCategory, string> = {
  general: "일반",
  meeting: "모임",
  trip: "여행",
  anniversary: "기념일",
  other: "기타",
};

export const EVENT_COLOR_LABELS: Record<EventColor, string> = {
  green: "초록",
  peach: "살구",
  lavender: "보라",
  blue: "파랑",
  rose: "분홍",
};

export const EVENT_RECURRENCES = ["none", "weekly", "monthly", "yearly"] as const;
export type EventRecurrence = (typeof EVENT_RECURRENCES)[number];

export const EVENT_RECURRENCE_LABELS: Record<EventRecurrence, string> = {
  none: "반복 안 함",
  weekly: "매주",
  monthly: "매월",
  yearly: "매년",
};
