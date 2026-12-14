import { and, count, desc, eq, lt, or, sql } from "drizzle-orm";
import { getDb } from "@/db";
import { comments, notifications, teamMembers, users } from "@/db/schema";
import { getPhotoRecord } from "@/lib/server/album";
import { HttpError } from "@/lib/server/http";

type CommentRecord = typeof comments.$inferSelect;
const COMMENT_PAGE_SIZE = 30;
const MAX_COMMENT_LENGTH = 500;

type CommentCursor = { version: 1; teamId: string; photoId: string; createdAt: number; id: string };

export interface CommentPage {
  comments: CommentView[];
  nextCursor: string | null;
  totalCount: number;
}

export interface CommentView {
  id: string;
  teamId: string;
  photoId: string;
  userId: string;
  authorNickname: string;
  content: string;
  createdAt: string;
  updatedAt: string;
}

function commentView(comment: CommentRecord, authorNickname: string): CommentView {
  return {
    id: comment.id,
    teamId: comment.teamId,
    photoId: comment.photoId,
    userId: comment.userId,
    authorNickname,
    content: comment.content,
    createdAt: new Date(comment.createdAt).toISOString(),
    updatedAt: new Date(comment.updatedAt).toISOString(),
  };
}

export function validateCommentContent(input: unknown): string {
  if (typeof input !== "object" || input === null || !("content" in input)) {
    throw new HttpError(400, "댓글 내용을 입력해주세요.");
  }
  const raw = (input as { content: unknown }).content;
  if (typeof raw !== "string") throw new HttpError(400, "댓글 내용을 입력해주세요.");
  const content = raw.trim();
  if (!content) throw new HttpError(400, "빈 댓글은 등록할 수 없습니다.");
  if (content.length > MAX_COMMENT_LENGTH) throw new HttpError(400, "댓글은 500자 이하로 입력해주세요.");
  return content;
}

function decodeCursor(raw: string, teamId: string, photoId: string): CommentCursor {
  if (raw.length > 512 || !/^[A-Za-z0-9_-]+$/.test(raw)) throw new HttpError(400, "잘못된 댓글 페이지입니다.");
  try {
    const parsed: unknown = JSON.parse(atob(raw.replace(/-/g, "+").replace(/_/g, "/")));
    if (typeof parsed !== "object" || parsed === null) throw new Error("invalid cursor");
    const cursor = parsed as Partial<CommentCursor>;
    if (cursor.version !== 1 || cursor.teamId !== teamId || cursor.photoId !== photoId ||
        !Number.isSafeInteger(cursor.createdAt) ||
        typeof cursor.id !== "string" || !/^[a-zA-Z0-9-]{1,80}$/.test(cursor.id) ||
        cursor.createdAt! < 0) {
      throw new Error("invalid cursor");
    }
    return cursor as CommentCursor;
  } catch {
    throw new HttpError(400, "잘못된 댓글 페이지입니다.");
  }
}

function encodeCursor(cursor: CommentCursor): string {
  return btoa(JSON.stringify(cursor)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export async function listComments(teamId: string, photoId: string, rawCursor?: string | null): Promise<CommentPage> {
  await getPhotoRecord(teamId, photoId);
  const cursor = rawCursor ? decodeCursor(rawCursor, teamId, photoId) : null;
  const baseFilter = and(eq(comments.teamId, teamId), eq(comments.photoId, photoId));
  // Descending (createdAt, id) gives a deterministic boundary even when many
  // comments share a timestamp. Newer inserts cannot shift already loaded rows.
  const pageFilter = cursor
    ? and(baseFilter, or(lt(comments.createdAt, cursor.createdAt), and(eq(comments.createdAt, cursor.createdAt), lt(comments.id, cursor.id))))
    : baseFilter;
  const rows = await getDb()
    .select({ comment: comments, authorNickname: sql<string>`coalesce(${teamMembers.teamNickname}, ${users.nickname})` })
    .from(comments)
    .innerJoin(users, eq(comments.userId, users.id))
    .leftJoin(teamMembers, and(eq(teamMembers.teamId, comments.teamId), eq(teamMembers.userId, comments.userId)))
    .where(pageFilter)
    .orderBy(desc(comments.createdAt), desc(comments.id))
    .limit(COMMENT_PAGE_SIZE + 1);
  const [{ totalCount }] = await getDb().select({ totalCount: count() }).from(comments).where(baseFilter);
  const pageRows = rows.slice(0, COMMENT_PAGE_SIZE);
  const last = pageRows.at(-1)?.comment;
  return {
    comments: pageRows.map(({ comment, authorNickname }) => commentView(comment, authorNickname)),
    nextCursor: rows.length > COMMENT_PAGE_SIZE && last
      ? encodeCursor({ version: 1, teamId, photoId, createdAt: last.createdAt, id: last.id })
      : null,
    totalCount,
  };
}

export async function createComment(
  teamId: string,
  photoId: string,
  userId: string,
  authorNickname: string,
  content: string,
): Promise<CommentView> {
  const photo = await getPhotoRecord(teamId, photoId);
  const now = Date.now();
  const comment: CommentRecord = {
    id: crypto.randomUUID(),
    teamId,
    photoId,
    userId,
    content,
    createdAt: now,
    updatedAt: now,
  };
  await getDb().insert(comments).values(comment);
  if (photo.userId !== userId) await notifyPhotoOwner(teamId, photoId, photo.userId, authorNickname, content, now);
  return commentView(comment, authorNickname);
}

/** The uploader sees the comment in the notification center; a push follows on the next reminder run. */
async function notifyPhotoOwner(teamId: string, photoId: string, ownerId: string, authorNickname: string, content: string, now: number) {
  try {
    const preview = content.length > 80 ? `${content.slice(0, 79)}…` : content;
    await getDb().insert(notifications).values({
      id: crypto.randomUUID(), eventId: null, photoId, teamId, userId: ownerId, kind: "COMMENT",
      title: `${authorNickname}님이 내 사진에 댓글을 남겼어요`, body: preview,
      dueAt: now, createdAt: now, pushAttempts: 0,
    });
  } catch (error) {
    // The comment itself is saved; a missing notification must not fail the request.
    console.error("Comment notification failed", error instanceof Error ? error.message : "unknown error");
  }
}

/** Used to determine the team for ID-only comment routes after authentication. */
export async function getCommentRecord(commentId: string): Promise<CommentRecord> {
  if (!commentId || commentId.length > 80) throw new HttpError(404, "댓글을 찾을 수 없습니다.");
  const [comment] = await getDb().select().from(comments).where(eq(comments.id, commentId)).limit(1);
  if (!comment) throw new HttpError(404, "댓글을 찾을 수 없습니다.");
  return comment;
}

export async function updateComment(
  teamId: string,
  commentId: string,
  userId: string,
  authorNickname: string,
  content: string,
): Promise<CommentView> {
  const current = await getCommentRecord(commentId);
  if (current.teamId !== teamId) throw new HttpError(404, "댓글을 찾을 수 없습니다.");
  if (current.userId !== userId) throw new HttpError(403, "본인의 댓글만 수정할 수 있습니다.");
  const updatedAt = Math.max(Date.now(), current.createdAt + 1);
  await getDb().update(comments)
    .set({ content, updatedAt })
    .where(and(eq(comments.id, commentId), eq(comments.teamId, teamId), eq(comments.userId, userId)));
  return commentView({ ...current, content, updatedAt }, authorNickname);
}

/** The author, or the team owner moderating the team, deletes a comment. */
export async function deleteComment(teamId: string, commentId: string, userId: string, isTeamOwner = false): Promise<void> {
  const current = await getCommentRecord(commentId);
  if (current.teamId !== teamId) throw new HttpError(404, "댓글을 찾을 수 없습니다.");
  if (current.userId !== userId && !isTeamOwner) throw new HttpError(403, "본인의 댓글만 삭제할 수 있습니다.");
  await getDb().delete(comments)
    .where(and(eq(comments.id, commentId), eq(comments.teamId, teamId), isTeamOwner ? undefined : eq(comments.userId, userId)));
}
