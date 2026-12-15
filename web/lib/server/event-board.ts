import { and, asc, count, eq, inArray, ne, sql } from "drizzle-orm";
import { z } from "zod";
import { getDb } from "@/db";
import { eventChecklistItems, eventComments, eventExpenses, eventExpenseShares, notifications, teamMembers, users } from "@/db/schema";
import { findCalendarRow, type CalendarRow } from "@/lib/server/calendar-repository";
import { HttpError } from "@/lib/server/http";
import { requireTeamMember } from "@/lib/server/permissions";

// The event board: comments, a shared checklist and expense splitting. Each belongs to the
// whole event (every occurrence of a repeating one) and is visible to current team members.

const MAX_COMMENTS = 300;
const MAX_CHECKLIST_ITEMS = 100;
const MAX_EXPENSES = 200;
const MAX_EXPENSE_PARTICIPANTS = 50;

type Member = Awaited<ReturnType<typeof requireTeamMember>>;
type BoardContext = Member & { event: CalendarRow; isOwner: boolean };

async function boardContext(teamId: string, eventId: string): Promise<BoardContext> {
  const member = await requireTeamMember(teamId);
  if (!eventId || eventId.length > 80) throw new HttpError(404, "일정을 찾을 수 없습니다.");
  const event = await findCalendarRow(teamId, eventId);
  if (!event) throw new HttpError(404, "일정을 찾을 수 없습니다.");
  return { ...member, event, isOwner: member.membership.role === "OWNER" };
}

function checkId(id: string, label: string): void {
  if (!id || id.length > 80) throw new HttpError(404, `${label}을(를) 찾을 수 없습니다.`);
}

/** Team nicknames for the given users; former members keep their account nickname. */
async function nicknames(teamId: string, userIds: string[]): Promise<Map<string, { nickname: string; isMember: boolean }>> {
  const ids = [...new Set(userIds)];
  if (!ids.length) return new Map();
  const rows = await getDb().select({
    id: users.id,
    nickname: sql<string>`coalesce(${teamMembers.teamNickname}, ${users.nickname})`,
    isMember: sql<boolean>`${teamMembers.userId} is not null`,
  }).from(users)
    .leftJoin(teamMembers, and(eq(teamMembers.teamId, teamId), eq(teamMembers.userId, users.id)))
    .where(inArray(users.id, ids));
  return new Map(rows.map(row => [row.id, { nickname: row.nickname, isMember: row.isMember }]));
}

async function assertCurrentMembers(teamId: string, userIds: string[], message: string): Promise<void> {
  const ids = [...new Set(userIds)];
  if (!ids.length) return;
  const [{ value }] = await getDb().select({ value: count() }).from(teamMembers)
    .where(and(eq(teamMembers.teamId, teamId), inArray(teamMembers.userId, ids)));
  if (value !== ids.length) throw new HttpError(400, message);
}

// ---------------------------------------------------------------- comments

export type EventCommentView = {
  id: string; eventId: string; userId: string; authorNickname: string;
  content: string; createdAt: string; updatedAt: string;
};

const commentSchema = z.object({ content: z.string() }).strict();

function commentContent(payload: unknown): string {
  const parsed = commentSchema.safeParse(payload);
  if (!parsed.success) throw new HttpError(400, "댓글 내용을 입력해주세요.");
  const content = parsed.data.content.trim();
  if (!content) throw new HttpError(400, "빈 댓글은 등록할 수 없습니다.");
  if (content.length > 500) throw new HttpError(400, "댓글은 500자 이하로 입력해주세요.");
  return content;
}

export async function listEventComments(teamId: string, eventId: string): Promise<{ comments: EventCommentView[]; totalCount: number }> {
  await boardContext(teamId, eventId);
  const db = getDb();
  // The newest MAX_COMMENTS, shown oldest first.
  const rows = await db.select({
    comment: eventComments,
    authorNickname: sql<string>`coalesce(${teamMembers.teamNickname}, ${users.nickname})`,
  }).from(eventComments)
    .innerJoin(users, eq(users.id, eventComments.userId))
    .leftJoin(teamMembers, and(eq(teamMembers.teamId, eventComments.teamId), eq(teamMembers.userId, eventComments.userId)))
    .where(and(eq(eventComments.teamId, teamId), eq(eventComments.eventId, eventId)))
    .orderBy(sql`${eventComments.createdAt} desc`, sql`${eventComments.id} desc`)
    .limit(MAX_COMMENTS);
  const [{ totalCount }] = await db.select({ totalCount: count() }).from(eventComments)
    .where(and(eq(eventComments.teamId, teamId), eq(eventComments.eventId, eventId)));
  return {
    comments: rows.reverse().map(({ comment, authorNickname }) => ({
      id: comment.id, eventId: comment.eventId, userId: comment.userId, authorNickname, content: comment.content,
      createdAt: new Date(comment.createdAt).toISOString(), updatedAt: new Date(comment.updatedAt).toISOString(),
    })),
    totalCount,
  };
}

export async function createEventComment(teamId: string, eventId: string, payload: unknown): Promise<EventCommentView> {
  const { user, membership, event } = await boardContext(teamId, eventId);
  const content = commentContent(payload);
  const now = Date.now();
  const comment = { id: crypto.randomUUID(), eventId, teamId, userId: user.id, content, createdAt: now, updatedAt: now };
  await getDb().insert(eventComments).values(comment);
  const authorNickname = membership.teamNickname ?? user.nickname;
  await notifyEventThread(teamId, event, user.id, authorNickname, content, now);
  return { ...comment, authorNickname, createdAt: new Date(now).toISOString(), updatedAt: new Date(now).toISOString() };
}

/** The event's author and earlier commenters who are still members hear about a new comment. */
async function notifyEventThread(teamId: string, event: CalendarRow, authorId: string, authorNickname: string, content: string, now: number) {
  try {
    const db = getDb();
    const earlier = await db.selectDistinct({ userId: eventComments.userId }).from(eventComments)
      .where(and(eq(eventComments.eventId, event.id), ne(eventComments.userId, authorId)));
    const candidates = [...new Set([event.userId, ...earlier.map(row => row.userId)])].filter(id => id !== authorId);
    if (!candidates.length) return;
    const members = await db.select({ userId: teamMembers.userId }).from(teamMembers)
      .where(and(eq(teamMembers.teamId, teamId), inArray(teamMembers.userId, candidates)));
    if (!members.length) return;
    const preview = content.length > 80 ? `${content.slice(0, 79)}…` : content;
    await db.insert(notifications).values(members.map(({ userId }) => ({
      id: crypto.randomUUID(), eventId: event.id, photoId: null, teamId, userId, kind: "EVENT_COMMENT" as const,
      title: `${authorNickname}님이 '${event.title.length > 30 ? `${event.title.slice(0, 29)}…` : event.title}'에 댓글을 남겼어요`,
      body: preview, dueAt: now, createdAt: now, pushAttempts: 0,
    }))).onConflictDoNothing();
  } catch (error) {
    // The comment is saved; a missing notification must not fail the request.
    console.error("Event comment notification failed", error instanceof Error ? error.message : "unknown error");
  }
}

async function findEventComment(teamId: string, eventId: string, commentId: string) {
  checkId(commentId, "댓글");
  const [comment] = await getDb().select().from(eventComments)
    .where(and(eq(eventComments.id, commentId), eq(eventComments.teamId, teamId), eq(eventComments.eventId, eventId))).limit(1);
  if (!comment) throw new HttpError(404, "댓글을 찾을 수 없습니다.");
  return comment;
}

export async function updateEventComment(teamId: string, eventId: string, commentId: string, payload: unknown): Promise<EventCommentView> {
  const { user, membership } = await boardContext(teamId, eventId);
  const comment = await findEventComment(teamId, eventId, commentId);
  if (comment.userId !== user.id) throw new HttpError(403, "본인이 작성한 댓글만 수정할 수 있습니다.");
  const content = commentContent(payload);
  const now = Date.now();
  await getDb().update(eventComments).set({ content, updatedAt: now })
    .where(and(eq(eventComments.id, commentId), eq(eventComments.userId, user.id)));
  return {
    id: comment.id, eventId, userId: user.id, authorNickname: membership.teamNickname ?? user.nickname, content,
    createdAt: new Date(comment.createdAt).toISOString(), updatedAt: new Date(now).toISOString(),
  };
}

export async function deleteEventComment(teamId: string, eventId: string, commentId: string): Promise<void> {
  const { user, isOwner } = await boardContext(teamId, eventId);
  const comment = await findEventComment(teamId, eventId, commentId);
  if (comment.userId !== user.id && !isOwner) throw new HttpError(403, "본인 댓글만 삭제할 수 있습니다.");
  await getDb().delete(eventComments).where(eq(eventComments.id, commentId));
}

// ---------------------------------------------------------------- checklist

export type ChecklistItemView = {
  id: string; title: string;
  assigneeId: string | null; assigneeNickname: string | null;
  done: boolean; doneByNickname: string | null; doneAt: string | null;
  createdBy: string; canDelete: boolean;
};

async function checklistViews(teamId: string, eventId: string, userId: string, canDeleteAll: boolean): Promise<ChecklistItemView[]> {
  const rows = await getDb().select().from(eventChecklistItems)
    .where(and(eq(eventChecklistItems.teamId, teamId), eq(eventChecklistItems.eventId, eventId)))
    .orderBy(asc(eventChecklistItems.createdAt), asc(eventChecklistItems.id));
  const names = await nicknames(teamId, rows.flatMap(row => [row.assigneeId, row.doneBy].filter((id): id is string => Boolean(id))));
  return rows.map(row => ({
    id: row.id, title: row.title,
    assigneeId: row.assigneeId, assigneeNickname: row.assigneeId ? names.get(row.assigneeId)?.nickname ?? null : null,
    done: row.doneAt !== null, doneByNickname: row.doneBy ? names.get(row.doneBy)?.nickname ?? null : null,
    doneAt: row.doneAt === null ? null : new Date(row.doneAt).toISOString(),
    createdBy: row.createdBy, canDelete: canDeleteAll || row.createdBy === userId,
  }));
}

export async function listChecklist(teamId: string, eventId: string): Promise<{ items: ChecklistItemView[] }> {
  const { user, event, isOwner } = await boardContext(teamId, eventId);
  return { items: await checklistViews(teamId, eventId, user.id, isOwner || event.userId === user.id) };
}

const titleSchema = z.string().trim().min(1, "항목 이름을 입력해주세요.").max(100, "항목은 100자 이하로 입력해주세요.");
const createItemSchema = z.object({ title: titleSchema, assigneeId: z.string().max(80).nullable().optional() }).strict();
const updateItemSchema = z.object({
  title: titleSchema.optional(),
  done: z.boolean().optional(),
  assigneeId: z.string().max(80).nullable().optional(),
}).strict().refine(value => Object.keys(value).length > 0, "바꿀 내용을 선택해주세요.");

function issue(error: z.ZodError, fallback: string): string {
  return error.issues[0]?.message && !/^(Invalid|Expected|Required|Unrecognized)/.test(error.issues[0].message) ? error.issues[0].message : fallback;
}

export async function addChecklistItem(teamId: string, eventId: string, payload: unknown): Promise<{ items: ChecklistItemView[] }> {
  const { user, event, isOwner } = await boardContext(teamId, eventId);
  const parsed = createItemSchema.safeParse(payload);
  if (!parsed.success) throw new HttpError(400, issue(parsed.error, "항목을 확인해주세요."));
  const assigneeId = parsed.data.assigneeId ?? null;
  if (assigneeId) await assertCurrentMembers(teamId, [assigneeId], "담당자는 현재 팀원 중에서 골라주세요.");
  const db = getDb();
  const [{ value }] = await db.select({ value: count() }).from(eventChecklistItems).where(eq(eventChecklistItems.eventId, eventId));
  if (value >= MAX_CHECKLIST_ITEMS) throw new HttpError(409, `체크리스트는 일정마다 ${MAX_CHECKLIST_ITEMS}개까지 만들 수 있어요.`);
  await db.insert(eventChecklistItems).values({
    id: crypto.randomUUID(), eventId, teamId, title: parsed.data.title, assigneeId,
    doneAt: null, doneBy: null, createdBy: user.id, createdAt: Date.now(),
  });
  return { items: await checklistViews(teamId, eventId, user.id, isOwner || event.userId === user.id) };
}

async function findChecklistItem(teamId: string, eventId: string, itemId: string) {
  checkId(itemId, "항목");
  const [item] = await getDb().select().from(eventChecklistItems)
    .where(and(eq(eventChecklistItems.id, itemId), eq(eventChecklistItems.teamId, teamId), eq(eventChecklistItems.eventId, eventId))).limit(1);
  if (!item) throw new HttpError(404, "항목을 찾을 수 없습니다.");
  return item;
}

/** Any member can tick an item or take it on; only its creator, the event author or the owner renames it. */
export async function updateChecklistItem(teamId: string, eventId: string, itemId: string, payload: unknown): Promise<{ items: ChecklistItemView[] }> {
  const { user, event, isOwner } = await boardContext(teamId, eventId);
  const item = await findChecklistItem(teamId, eventId, itemId);
  const parsed = updateItemSchema.safeParse(payload);
  if (!parsed.success) throw new HttpError(400, issue(parsed.error, "항목을 확인해주세요."));
  const manager = isOwner || event.userId === user.id || item.createdBy === user.id;
  if (parsed.data.title !== undefined && !manager) throw new HttpError(403, "항목 이름은 만든 사람만 바꿀 수 있습니다.");
  if (parsed.data.assigneeId) await assertCurrentMembers(teamId, [parsed.data.assigneeId], "담당자는 현재 팀원 중에서 골라주세요.");
  const changes: Partial<typeof eventChecklistItems.$inferInsert> = {};
  if (parsed.data.title !== undefined) changes.title = parsed.data.title;
  if (parsed.data.assigneeId !== undefined) changes.assigneeId = parsed.data.assigneeId;
  if (parsed.data.done !== undefined) {
    changes.doneAt = parsed.data.done ? Date.now() : null;
    changes.doneBy = parsed.data.done ? user.id : null;
  }
  await getDb().update(eventChecklistItems).set(changes).where(eq(eventChecklistItems.id, itemId));
  return { items: await checklistViews(teamId, eventId, user.id, isOwner || event.userId === user.id) };
}

export async function deleteChecklistItem(teamId: string, eventId: string, itemId: string): Promise<{ items: ChecklistItemView[] }> {
  const { user, event, isOwner } = await boardContext(teamId, eventId);
  const item = await findChecklistItem(teamId, eventId, itemId);
  const manager = isOwner || event.userId === user.id;
  if (!manager && item.createdBy !== user.id) throw new HttpError(403, "항목은 만든 사람, 일정 작성자, 방장만 지울 수 있습니다.");
  await getDb().delete(eventChecklistItems).where(eq(eventChecklistItems.id, itemId));
  return { items: await checklistViews(teamId, eventId, user.id, manager) };
}

// ---------------------------------------------------------------- expenses

export type Transfer = { fromUserId: string; toUserId: string; amount: number };
export type SettlementInput = { amount: number; payerId: string; participantIds: string[] }[];

/**
 * Splits each expense evenly in whole won (the first participants by id absorb the
 * remainder, so the shares always add up), then pairs the largest debtor with the
 * largest creditor until everyone is even. Returns balances (paid - owed) and transfers.
 */
export function settle(expenses: SettlementInput): { balances: Map<string, { paid: number; owed: number }>; transfers: Transfer[] } {
  const balances = new Map<string, { paid: number; owed: number }>();
  const entry = (id: string) => {
    let value = balances.get(id);
    if (!value) { value = { paid: 0, owed: 0 }; balances.set(id, value); }
    return value;
  };
  for (const expense of expenses) {
    const people = [...new Set(expense.participantIds)].sort();
    if (!people.length) continue;
    entry(expense.payerId).paid += expense.amount;
    const base = Math.floor(expense.amount / people.length);
    const remainder = expense.amount - base * people.length;
    people.forEach((id, index) => { entry(id).owed += base + (index < remainder ? 1 : 0); });
  }
  const net = [...balances].map(([id, value]) => ({ id, net: value.paid - value.owed }));
  const creditors = net.filter(item => item.net > 0).sort((a, b) => b.net - a.net || a.id.localeCompare(b.id));
  const debtors = net.filter(item => item.net < 0).map(item => ({ id: item.id, net: -item.net }))
    .sort((a, b) => b.net - a.net || a.id.localeCompare(b.id));
  const transfers: Transfer[] = [];
  let c = 0;
  let d = 0;
  while (c < creditors.length && d < debtors.length) {
    const amount = Math.min(creditors[c].net, debtors[d].net);
    transfers.push({ fromUserId: debtors[d].id, toUserId: creditors[c].id, amount });
    creditors[c].net -= amount;
    debtors[d].net -= amount;
    if (creditors[c].net === 0) c++;
    if (debtors[d].net === 0) d++;
  }
  return { balances, transfers };
}

export type ExpenseBoard = {
  expenses: { id: string; title: string; amount: number; payerId: string; payerNickname: string;
    participants: { userId: string; nickname: string }[]; createdAt: string; canDelete: boolean }[];
  total: number;
  people: { userId: string; nickname: string; isMember: boolean; paid: number; owed: number; balance: number }[];
  transfers: { fromUserId: string; fromNickname: string; toUserId: string; toNickname: string; amount: number }[];
};

async function expenseBoard(teamId: string, eventId: string, userId: string, canDeleteAll: boolean): Promise<ExpenseBoard> {
  const db = getDb();
  const rows = await db.select().from(eventExpenses)
    .where(and(eq(eventExpenses.teamId, teamId), eq(eventExpenses.eventId, eventId)))
    .orderBy(asc(eventExpenses.createdAt), asc(eventExpenses.id));
  const shares = rows.length ? await db.select().from(eventExpenseShares)
    .where(inArray(eventExpenseShares.expenseId, rows.map(row => row.id))) : [];
  const byExpense = new Map<string, string[]>();
  shares.forEach(share => byExpense.set(share.expenseId, [...(byExpense.get(share.expenseId) ?? []), share.userId]));
  const input = rows.map(row => ({ amount: row.amount, payerId: row.payerId, participantIds: byExpense.get(row.id) ?? [] }));
  const { balances, transfers } = settle(input);
  const names = await nicknames(teamId, [...balances.keys(), ...rows.map(row => row.payerId)]);
  const name = (id: string) => names.get(id)?.nickname ?? "알 수 없음";
  return {
    expenses: rows.map(row => ({
      id: row.id, title: row.title, amount: row.amount, payerId: row.payerId, payerNickname: name(row.payerId),
      participants: (byExpense.get(row.id) ?? []).sort().map(id => ({ userId: id, nickname: name(id) })),
      createdAt: new Date(row.createdAt).toISOString(),
      canDelete: canDeleteAll || row.createdBy === userId || row.payerId === userId,
    })),
    total: rows.reduce((sum, row) => sum + row.amount, 0),
    people: [...balances].map(([id, value]) => ({
      userId: id, nickname: name(id), isMember: names.get(id)?.isMember ?? false,
      paid: value.paid, owed: value.owed, balance: value.paid - value.owed,
    })).sort((a, b) => b.balance - a.balance || a.nickname.localeCompare(b.nickname, "ko")),
    transfers: transfers.map(item => ({ ...item, fromNickname: name(item.fromUserId), toNickname: name(item.toUserId) })),
  };
}

export async function getExpenses(teamId: string, eventId: string): Promise<ExpenseBoard> {
  const { user, isOwner } = await boardContext(teamId, eventId);
  return expenseBoard(teamId, eventId, user.id, isOwner);
}

const expenseSchema = z.object({
  title: z.string().trim().min(1, "항목 이름을 입력해주세요.").max(60, "항목은 60자 이하로 입력해주세요."),
  amount: z.number().int("금액은 원 단위 정수로 입력해주세요.").min(1, "금액은 1원 이상이어야 합니다.").max(100_000_000, "금액은 1억 원 이하로 입력해주세요."),
  payerId: z.string().min(1).max(80),
  participantIds: z.array(z.string().min(1).max(80)).min(1, "나눌 사람을 한 명 이상 골라주세요.").max(MAX_EXPENSE_PARTICIPANTS),
}).strict();

export async function addExpense(teamId: string, eventId: string, payload: unknown): Promise<ExpenseBoard> {
  const { user, isOwner } = await boardContext(teamId, eventId);
  const parsed = expenseSchema.safeParse(payload);
  if (!parsed.success) throw new HttpError(400, issue(parsed.error, "비용 정보를 확인해주세요."));
  const participantIds = [...new Set(parsed.data.participantIds)];
  await assertCurrentMembers(teamId, [parsed.data.payerId, ...participantIds], "결제한 사람과 나눌 사람은 현재 팀원 중에서 골라주세요.");
  const db = getDb();
  const [{ value }] = await db.select({ value: count() }).from(eventExpenses).where(eq(eventExpenses.eventId, eventId));
  if (value >= MAX_EXPENSES) throw new HttpError(409, `비용은 일정마다 ${MAX_EXPENSES}건까지 기록할 수 있어요.`);
  const id = crypto.randomUUID();
  await db.transaction(async (tx) => {
    await tx.insert(eventExpenses).values({
      id, eventId, teamId, title: parsed.data.title, amount: parsed.data.amount,
      payerId: parsed.data.payerId, createdBy: user.id, createdAt: Date.now(),
    });
    await tx.insert(eventExpenseShares).values(participantIds.map(userId => ({ expenseId: id, userId })));
  });
  return expenseBoard(teamId, eventId, user.id, isOwner);
}

/** The person who recorded it, the payer or the owner removes an expense; there is no edit. */
export async function deleteExpense(teamId: string, eventId: string, expenseId: string): Promise<ExpenseBoard> {
  const { user, isOwner } = await boardContext(teamId, eventId);
  checkId(expenseId, "비용");
  const db = getDb();
  const [expense] = await db.select().from(eventExpenses)
    .where(and(eq(eventExpenses.id, expenseId), eq(eventExpenses.teamId, teamId), eq(eventExpenses.eventId, eventId))).limit(1);
  if (!expense) throw new HttpError(404, "비용을 찾을 수 없습니다.");
  if (!isOwner && expense.createdBy !== user.id && expense.payerId !== user.id) {
    throw new HttpError(403, "비용은 기록한 사람, 결제한 사람, 방장만 지울 수 있습니다.");
  }
  await db.delete(eventExpenses).where(eq(eventExpenses.id, expenseId));
  return expenseBoard(teamId, eventId, user.id, isOwner);
}
