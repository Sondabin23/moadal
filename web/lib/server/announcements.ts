import { desc, eq } from "drizzle-orm";
import { z } from "zod";
import { getDb } from "@/db";
import { adminActions, announcements } from "@/db/schema";
import { type User } from "./auth";
import { HttpError } from "./http";

const PAGE_SIZE = 5;
// Keep request bodies bounded for Worker memory, while leaving notice text unrestricted in the editor.
export const ANNOUNCEMENT_REQUEST_MAX_BYTES = 1024 * 1024;
const announcementInput = z.object({
  title: z.string().trim().min(1).max(120),
  content: z.string().trim().min(1),
}).strict();
const announcementPatch = announcementInput.partial().refine(
  value => value.title !== undefined || value.content !== undefined,
);

function parseInput(input: unknown, editing: false): z.infer<typeof announcementInput>;
function parseInput(input: unknown, editing: true): Partial<z.infer<typeof announcementInput>>;
function parseInput(input: unknown, editing: boolean) {
  const parsed = editing ? announcementPatch.safeParse(input) : announcementInput.safeParse(input);
  if (!parsed.success) throw new HttpError(400, "제목(120자 이내)과 내용을 확인해주세요.");
  return parsed.data;
}

function assertAdmin(actor: User): void {
  if (!actor.isAdmin || actor.suspendedAt !== null) throw new HttpError(403, "관리자 권한이 필요합니다.");
}

function format(row: typeof announcements.$inferSelect) {
  return {
    id: row.id,
    title: row.title,
    content: row.content,
    authorNickname: row.authorNickname,
    createdAt: new Date(row.createdAt).toISOString(),
    updatedAt: new Date(row.updatedAt).toISOString(),
  };
}

export async function listAnnouncements(rawPage: string | null) {
  const page = rawPage === null ? 1 : Number(rawPage);
  if (rawPage !== null && (!/^[1-9]\d{0,3}$/.test(rawPage) || page > 1_000)) {
    throw new HttpError(400, "페이지 번호가 올바르지 않습니다.");
  }
  const rows = await getDb().select().from(announcements)
    .orderBy(desc(announcements.createdAt), desc(announcements.id))
    .limit(PAGE_SIZE + 1).offset((page - 1) * PAGE_SIZE);
  return { announcements: rows.slice(0, PAGE_SIZE).map(format), page, hasMore: rows.length > PAGE_SIZE };
}

export async function createAnnouncement(actor: User, input: unknown) {
  assertAdmin(actor);
  const values = parseInput(input, false);
  const now = Date.now();
  const row: typeof announcements.$inferInsert = {
    id: crypto.randomUUID(),
    authorId: actor.id,
    authorNickname: actor.nickname,
    title: values.title,
    content: values.content,
    createdAt: now,
    updatedAt: now,
  };
  const db = getDb();
  await db.transaction(async (tx) => {
    await tx.insert(announcements).values(row);
    await tx.insert(adminActions).values({ id: crypto.randomUUID(), actorId: actor.id,
      action: "공지사항 작성", target: row.title, createdAt: now });
  });
  return format(row as typeof announcements.$inferSelect);
}

export async function editAnnouncement(actor: User, id: string, input: unknown) {
  assertAdmin(actor);
  if (!id || id.length > 80) throw new HttpError(404, "공지사항을 찾을 수 없습니다.");
  const values = parseInput(input, true);
  const db = getDb();
  const [current] = await db.select().from(announcements).where(eq(announcements.id, id)).limit(1);
  if (!current) throw new HttpError(404, "공지사항을 찾을 수 없습니다.");
  const now = Date.now();
  const next = { ...current, ...values, updatedAt: now };
  await db.transaction(async (tx) => {
    await tx.update(announcements).set({ title: next.title, content: next.content, updatedAt: now })
      .where(eq(announcements.id, id));
    await tx.insert(adminActions).values({ id: crypto.randomUUID(), actorId: actor.id,
      action: "공지사항 수정", target: next.title, createdAt: now });
  });
  return format(next);
}

export async function deleteAnnouncement(actor: User, id: string): Promise<void> {
  assertAdmin(actor);
  if (!id || id.length > 80) throw new HttpError(404, "공지사항을 찾을 수 없습니다.");
  const db = getDb();
  const [current] = await db.select({ title: announcements.title }).from(announcements)
    .where(eq(announcements.id, id)).limit(1);
  if (!current) throw new HttpError(404, "공지사항을 찾을 수 없습니다.");
  await db.transaction(async (tx) => {
    await tx.delete(announcements).where(eq(announcements.id, id));
    await tx.insert(adminActions).values({ id: crypto.randomUUID(), actorId: actor.id,
      action: "공지사항 삭제", target: current.title, createdAt: Date.now() });
  });
}
