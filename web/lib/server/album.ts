import { and, desc, eq, gte, isNull, lt, or, sql } from "drizzle-orm";
import sharp from "sharp";
import { getDb } from "@/db";
import { calendarEvents, comments, photos, teamMembers, users } from "@/db/schema";
import { HttpError } from "@/lib/server/http";
import { photoDaySql } from "@/lib/server/local-day";
import { imageStorage } from "@/lib/server/storage";
import { purgeStoredObjects, queueStorageDeletion } from "@/lib/server/storage-cleanup";

// ALB-02..05, SEC-11: all upload checks run on the server.
const MAX_FILES = 10;
// Vercel Functions cap request and response bodies at 4.5 MB. The browser sends
// one compressed original and one small thumbnail per request.
const MAX_IMAGE_BYTES = Math.floor(3.5 * 1024 * 1024);
const MAX_THUMBNAIL_BYTES = 256 * 1024;
const MAX_IMAGE_PIXELS = 20_000_000;
const MIME_BY_EXTENSION = {
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  png: "image/png",
  webp: "image/webp",
} as const;

type ImageMime = (typeof MIME_BY_EXTENSION)[keyof typeof MIME_BY_EXTENSION];
type PhotoRecord = typeof photos.$inferSelect;
type PhotoRange = { start: number; end: number };
type PhotoCalendarRange = { start: string; end: string };

export function parseCalendarDate(value: FormDataEntryValue | string | null): string | null {
  if (value === null) return null;
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    throw new HttpError(400, "사진을 표시할 날짜를 확인해주세요.");
  }
  const [year, month, day] = value.split("-").map(Number);
  const date = new Date(0);
  date.setUTCFullYear(year, month - 1, day);
  date.setUTCHours(0, 0, 0, 0);
  if (year < 1 || date.getUTCFullYear() !== year || date.getUTCMonth() + 1 !== month || date.getUTCDate() !== day) {
    throw new HttpError(400, "사진을 표시할 날짜를 확인해주세요.");
  }
  return value;
}

/** Event ids are UUIDs created by the server; anything else cannot name a team event. */
export function parseEventId(value: FormDataEntryValue | string | null | undefined): string | null {
  if (value === null || value === undefined || value === "") return null;
  if (typeof value !== "string" || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value)) {
    throw new HttpError(400, "연결할 일정을 확인해주세요.");
  }
  return value.toLowerCase();
}

/** A photo may only point at an event of the same team. */
async function requireTeamEvent(teamId: string, eventId: string): Promise<void> {
  const [event] = await getDb().select({ id: calendarEvents.id }).from(calendarEvents)
    .where(and(eq(calendarEvents.id, eventId), eq(calendarEvents.teamId, teamId))).limit(1);
  if (!event) throw new HttpError(404, "연결할 일정을 찾을 수 없습니다.");
}

const UTC_TIMESTAMP = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.(\d{1,3}))?Z$/;

function parseUtcTimestamp(value: string): number {
  const match = UTC_TIMESTAMP.exec(value);
  if (!match) throw new HttpError(400, "조회 기간은 UTC ISO 날짜와 시간으로 입력해주세요.");
  const [, yearText, monthText, dayText, hourText, minuteText, secondText, fractionText] = match;
  const year = Number(yearText);
  const month = Number(monthText);
  const day = Number(dayText);
  const hour = Number(hourText);
  const minute = Number(minuteText);
  const second = Number(secondText);
  const millisecond = Number((fractionText ?? "0").padEnd(3, "0"));
  const date = new Date(0);
  date.setUTCFullYear(year, month - 1, day);
  date.setUTCHours(hour, minute, second, millisecond);
  if (
    year < 1 || date.getUTCFullYear() !== year || date.getUTCMonth() + 1 !== month ||
    date.getUTCDate() !== day || date.getUTCHours() !== hour ||
    date.getUTCMinutes() !== minute || date.getUTCSeconds() !== second
  ) {
    throw new HttpError(400, "조회 기간의 날짜와 시간을 확인해주세요.");
  }
  return date.getTime();
}

/** A half-open UTC interval, limited to the calendar grid's maximum span. */
export function parsePhotoRange(from: string | null, to: string | null): PhotoRange | null {
  if (from === null && to === null) return null;
  if (!from || !to) throw new HttpError(400, "조회 시작과 종료를 모두 입력해주세요.");
  const start = parseUtcTimestamp(from);
  const end = parseUtcTimestamp(to);
  if (end <= start || end - start > 50 * 86_400_000) {
    throw new HttpError(400, "조회 기간은 50일 이내로 지정해주세요.");
  }
  return { start, end };
}

/** A half-open range of dates shown in the calendar grid. */
export function parsePhotoCalendarRange(from: string | null, to: string | null): PhotoCalendarRange | null {
  if (from === null && to === null) return null;
  if (!from || !to) throw new HttpError(400, "캘린더 조회 시작과 종료를 모두 입력해주세요.");
  const start = parseCalendarDate(from);
  const end = parseCalendarDate(to);
  if (!start || !end || start >= end || Date.parse(`${end}T00:00:00Z`) - Date.parse(`${start}T00:00:00Z`) > 50 * 86_400_000) {
    throw new HttpError(400, "캘린더 조회 기간은 50일 이내로 지정해주세요.");
  }
  return { start, end };
}

export interface PhotoView {
  id: string;
  teamId: string;
  userId: string;
  uploaderNickname: string;
  fileSize: number;
  fileType: string;
  calendarDate: string | null;
  isCalendarCover: boolean;
  eventId: string | null;
  createdAt: string;
  imageUrl: string;
  thumbnailUrl: string;
}

export function photoView(photo: PhotoRecord, uploaderNickname: string): PhotoView {
  const base = `/api/v1/teams/${encodeURIComponent(photo.teamId)}/photos/${encodeURIComponent(photo.id)}`;
  return {
    id: photo.id,
    teamId: photo.teamId,
    userId: photo.userId,
    uploaderNickname,
    fileSize: photo.fileSize,
    fileType: photo.fileType,
    calendarDate: photo.calendarDate,
    isCalendarCover: photo.isCalendarCover ?? false,
    eventId: photo.eventId ?? null,
    createdAt: new Date(photo.createdAt).toISOString(),
    imageUrl: `${base}/image`,
    thumbnailUrl: `${base}/image?variant=thumbnail`,
  };
}

function detectedMime(bytes: Uint8Array): ImageMime | null {
  if (bytes.length >= 32 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    for (let index = bytes.length - 2; index >= 3; index--) {
      if (bytes[index] === 0xff && bytes[index + 1] === 0xd9) return "image/jpeg";
    }
  }
  if (
    bytes.length >= 33 &&
    bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e &&
    bytes[3] === 0x47 && bytes[4] === 0x0d && bytes[5] === 0x0a &&
    bytes[6] === 0x1a && bytes[7] === 0x0a &&
    bytes[12] === 0x49 && bytes[13] === 0x48 && bytes[14] === 0x44 && bytes[15] === 0x52
  ) {
    return "image/png";
  }
  if (
    bytes.length >= 20 &&
    bytes[0] === 0x52 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x46 &&
    bytes[8] === 0x57 && bytes[9] === 0x45 && bytes[10] === 0x42 && bytes[11] === 0x50 &&
    bytes[12] === 0x56 && bytes[13] === 0x50 && bytes[14] === 0x38 &&
    (bytes[15] === 0x20 || bytes[15] === 0x4c || bytes[15] === 0x58)
  ) {
    return "image/webp";
  }
  return null;
}

function fileExtension(file: File): keyof typeof MIME_BY_EXTENSION {
  const extension = /\.([a-z0-9]+)$/i.exec(file.name)?.[1].toLowerCase();
  if (!extension || !(extension in MIME_BY_EXTENSION)) {
    throw new HttpError(400, "JPG, PNG, WebP 이미지 파일만 업로드할 수 있습니다.");
  }
  return extension as keyof typeof MIME_BY_EXTENSION;
}

async function validateImage(file: File, maxBytes = MAX_IMAGE_BYTES): Promise<{ bytes: Uint8Array; mime: ImageMime; extension: string }> {
  if (file.size === 0 || file.size > maxBytes) {
    throw new HttpError(400, "사진 용량이 너무 큽니다. 다시 압축해 올려주세요.");
  }
  const extension = fileExtension(file);
  const mime = MIME_BY_EXTENSION[extension];
  if (file.type.toLowerCase() !== mime) {
    throw new HttpError(400, "파일 확장자와 MIME 형식이 일치하지 않습니다.");
  }
  const bytes = new Uint8Array(await file.arrayBuffer());
  if (detectedMime(bytes) !== mime) {
    throw new HttpError(400, "실제 이미지 형식을 확인할 수 없습니다.");
  }
  // Decode and encode on the server too: canvas processing in the browser is not
  // a trust boundary. Sharp removes EXIF, GPS, XMP and other metadata by default.
  let sanitized: Buffer;
  try {
    const image = sharp(bytes, { limitInputPixels: MAX_IMAGE_PIXELS, failOn: "error" }).autoOrient();
    if (mime === "image/jpeg") sanitized = await image.jpeg({ quality: 82 }).toBuffer();
    else if (mime === "image/png") sanitized = await image.png().toBuffer();
    else sanitized = await image.webp({ quality: 78 }).toBuffer();
  } catch {
    throw new HttpError(400, "이미지를 처리할 수 없습니다. 다른 사진을 선택해주세요.");
  }
  if (sanitized.byteLength === 0 || sanitized.byteLength > maxBytes) {
    throw new HttpError(400, "처리한 사진의 용량이 너무 큽니다. 더 작은 사진을 선택해주세요.");
  }
  return { bytes: sanitized, mime, extension };
}

function collectFiles(form: FormData, key: string): File[] {
  const values = form.getAll(key);
  if (values.some((value) => !(value instanceof File))) {
    throw new HttpError(400, "이미지 파일을 다시 선택해주세요.");
  }
  return values as File[];
}

export async function listPhotos(teamId: string, range: PhotoRange | null = null, calendarDay: string | null = null, calendarRange: PhotoCalendarRange | null = null): Promise<PhotoView[]> {
  if ((calendarDay !== null || calendarRange !== null) && range === null) {
    throw new HttpError(400, "날짜별 사진 조회에는 조회 기간이 필요합니다.");
  }
  if (calendarDay !== null && calendarRange !== null) {
    throw new HttpError(400, "하루 조회와 캘린더 기간 조회를 함께 사용할 수 없습니다.");
  }
  const rows = await getDb()
    .select({ photo: photos, uploaderNickname: sql<string>`coalesce(${teamMembers.teamNickname}, ${users.nickname})` })
    .from(photos)
    .innerJoin(users, eq(photos.userId, users.id))
    .leftJoin(teamMembers, and(eq(teamMembers.teamId, photos.teamId), eq(teamMembers.userId, photos.userId)))
    .where(range
      ? and(eq(photos.teamId, teamId), calendarDay
        ? or(eq(photos.calendarDate, calendarDay), and(isNull(photos.calendarDate), gte(photos.createdAt, range.start), lt(photos.createdAt, range.end)))
        : calendarRange
          ? or(
            and(gte(photos.calendarDate, calendarRange.start), lt(photos.calendarDate, calendarRange.end)),
            and(isNull(photos.calendarDate), gte(photos.createdAt, range.start), lt(photos.createdAt, range.end)),
          )
          : and(gte(photos.createdAt, range.start), lt(photos.createdAt, range.end)))
      : eq(photos.teamId, teamId))
    .orderBy(desc(photos.createdAt), desc(photos.id));
  return rows.map(({ photo, uploaderNickname }) => photoView(photo, uploaderNickname));
}

export const ALBUM_PAGE_SIZE = 60;

export type AlbumPage = { photos: PhotoView[]; nextCursor: string | null; total: number };

function decodeAlbumCursor(raw: string): { createdAt: number; id: string } {
  const match = /^(\d{1,16})_([a-zA-Z0-9-]{1,80})$/.exec(raw);
  const createdAt = match ? Number(match[1]) : NaN;
  if (!match || !Number.isSafeInteger(createdAt)) throw new HttpError(400, "사진 목록 위치를 확인할 수 없습니다. 새로고침해주세요.");
  return { createdAt, id: match[2] };
}

/** Album filters: who uploaded it, the month it belongs to (YYYY-MM, local day) and the linked event. */
export type AlbumFilters = { uploaderId?: string; month?: string; eventId?: string; offsetMs?: number };

export function parseAlbumFilters(query: URLSearchParams): AlbumFilters {
  const filters: AlbumFilters = {};
  const uploader = query.get("uploader");
  if (uploader) {
    if (!/^[a-zA-Z0-9-]{1,80}$/.test(uploader)) throw new HttpError(400, "올린 사람을 확인해주세요.");
    filters.uploaderId = uploader;
  }
  const month = query.get("month");
  if (month) {
    const match = /^(\d{4})-(0[1-9]|1[0-2])$/.exec(month);
    if (!match || Number(match[1]) < 2000 || Number(match[1]) > 2100) throw new HttpError(400, "월을 확인해주세요.");
    const offset = Number(query.get("offsetMinutes"));
    if (!query.get("offsetMinutes") || !Number.isInteger(offset) || offset < -840 || offset > 840) {
      throw new HttpError(400, "시간대 정보를 확인해주세요.");
    }
    filters.month = month;
    filters.offsetMs = offset * 60_000;
  }
  const event = query.get("event");
  if (event) {
    if (!/^[a-zA-Z0-9-]{1,80}$/.test(event)) throw new HttpError(400, "일정을 확인해주세요.");
    filters.eventId = event;
  }
  return filters;
}

function albumFilterSql(teamId: string, filters: AlbumFilters) {
  return and(
    eq(photos.teamId, teamId),
    filters.uploaderId ? eq(photos.userId, filters.uploaderId) : undefined,
    filters.eventId ? eq(photos.eventId, filters.eventId) : undefined,
    filters.month ? sql`substr(${photoDaySql(filters.offsetMs ?? 0)}, 1, 7) = ${filters.month}` : undefined,
  );
}

/** The album, newest first, a page at a time (keyset pagination on createdAt, id). */
export async function listAlbumPage(teamId: string, rawCursor: string | null, filters: AlbumFilters = {}, pageSize = ALBUM_PAGE_SIZE): Promise<AlbumPage> {
  const cursor = rawCursor ? decodeAlbumCursor(rawCursor) : null;
  const db = getDb();
  const filtered = albumFilterSql(teamId, filters);
  const rows = await db
    .select({ photo: photos, uploaderNickname: sql<string>`coalesce(${teamMembers.teamNickname}, ${users.nickname})` })
    .from(photos)
    .innerJoin(users, eq(photos.userId, users.id))
    .leftJoin(teamMembers, and(eq(teamMembers.teamId, photos.teamId), eq(teamMembers.userId, photos.userId)))
    .where(and(filtered, cursor
      ? or(lt(photos.createdAt, cursor.createdAt), and(eq(photos.createdAt, cursor.createdAt), lt(photos.id, cursor.id)))
      : undefined))
    .orderBy(desc(photos.createdAt), desc(photos.id))
    .limit(pageSize + 1);
  const page = rows.slice(0, pageSize);
  const last = page.at(-1)?.photo;
  const [{ total }] = await db.select({ total: sql<number>`count(*)::int` }).from(photos).where(filtered);
  return {
    photos: page.map(({ photo, uploaderNickname }) => photoView(photo, uploaderNickname)),
    nextCursor: rows.length > pageSize && last ? `${last.createdAt}_${last.id}` : null,
    total,
  };
}

/** Photos linked to one event, newest first. */
export async function listEventPhotos(teamId: string, eventId: string): Promise<PhotoView[]> {
  await requireTeamEvent(teamId, eventId);
  const rows = await getDb()
    .select({ photo: photos, uploaderNickname: sql<string>`coalesce(${teamMembers.teamNickname}, ${users.nickname})` })
    .from(photos)
    .innerJoin(users, eq(photos.userId, users.id))
    .leftJoin(teamMembers, and(eq(teamMembers.teamId, photos.teamId), eq(teamMembers.userId, photos.userId)))
    .where(and(eq(photos.teamId, teamId), eq(photos.eventId, eventId)))
    .orderBy(desc(photos.createdAt), desc(photos.id))
    .limit(200);
  return rows.map(({ photo, uploaderNickname }) => photoView(photo, uploaderNickname));
}

/** The uploader links their photo to a team event, or clears the link with null. */
export async function setPhotoEvent(teamId: string, photoId: string, userId: string, eventId: string | null): Promise<PhotoView> {
  const photo = await getPhotoRecord(teamId, photoId);
  if (photo.userId !== userId) throw new HttpError(403, "본인이 업로드한 사진만 일정에 연결할 수 있습니다.");
  if (eventId) await requireTeamEvent(teamId, eventId);
  const [updated] = await getDb().update(photos).set({ eventId })
    .where(and(eq(photos.id, photoId), eq(photos.teamId, teamId), eq(photos.userId, userId)))
    .returning({ id: photos.id });
  if (!updated) throw new HttpError(404, "사진을 찾을 수 없습니다.");
  return getPhoto(teamId, photoId);
}

export async function getPhotoRecord(teamId: string, photoId: string): Promise<PhotoRecord> {
  const [photo] = await getDb()
    .select()
    .from(photos)
    .where(and(eq(photos.id, photoId), eq(photos.teamId, teamId)))
    .limit(1);
  if (!photo) throw new HttpError(404, "사진을 찾을 수 없습니다.");
  return photo;
}

export async function getPhoto(teamId: string, photoId: string): Promise<PhotoView> {
  const [row] = await getDb()
    .select({ photo: photos, uploaderNickname: sql<string>`coalesce(${teamMembers.teamNickname}, ${users.nickname})` })
    .from(photos)
    .innerJoin(users, eq(photos.userId, users.id))
    .leftJoin(teamMembers, and(eq(teamMembers.teamId, photos.teamId), eq(teamMembers.userId, photos.userId)))
    .where(and(eq(photos.id, photoId), eq(photos.teamId, teamId)))
    .limit(1);
  if (!row) throw new HttpError(404, "사진을 찾을 수 없습니다.");
  return photoView(row.photo, row.uploaderNickname);
}

export async function setCalendarCover(teamId: string, photoId: string, day: string, offsetMinutes: number): Promise<PhotoView> {
  await getDb().transaction(async (tx) => {
    // One team/day update at a time, including simultaneous selections by two members.
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${teamId}), hashtext(${day}))`);
    const [photo] = await tx.select().from(photos)
      .where(and(eq(photos.id, photoId), eq(photos.teamId, teamId))).limit(1);
    if (!photo) throw new HttpError(404, "사진을 찾을 수 없습니다.");
    const displayedDay = photo.calendarDate ?? new Date(photo.createdAt - offsetMinutes * 60_000).toISOString().slice(0, 10);
    if (displayedDay !== day) throw new HttpError(400, "해당 날짜에 표시되는 사진만 대표 사진으로 설정할 수 있습니다.");
    await tx.update(photos).set({ isCalendarCover: false }).where(and(
      eq(photos.teamId, teamId), eq(photos.calendarDate, day), eq(photos.isCalendarCover, true),
    ));
    const updated = await tx.update(photos).set({ calendarDate: day, isCalendarCover: true })
      .where(and(eq(photos.id, photoId), eq(photos.teamId, teamId))).returning({ id: photos.id });
    if (!updated.length) throw new HttpError(404, "사진을 찾을 수 없습니다.");
  });
  return getPhoto(teamId, photoId);
}

export async function uploadPhotos(
  teamId: string,
  userId: string,
  uploaderNickname: string,
  form: FormData,
): Promise<PhotoView[]> {
  const files = collectFiles(form, "files");
  const thumbnails = collectFiles(form, "thumbnails");
  const calendarDate = parseCalendarDate(form.get("calendarDate"));
  const eventId = parseEventId(form.get("eventId"));
  if (files.length < 1 || files.length > MAX_FILES) {
    throw new HttpError(400, "사진을 한 번에 1장부터 10장까지 선택해주세요.");
  }
  if (thumbnails.length !== 0 && thumbnails.length !== files.length) {
    throw new HttpError(400, "썸네일은 사진마다 한 장씩 제공해주세요.");
  }
  const [membership] = await getDb().select({ teamNickname: teamMembers.teamNickname })
    .from(teamMembers)
    .where(and(eq(teamMembers.teamId, teamId), eq(teamMembers.userId, userId)))
    .limit(1);
  const displayNickname = membership?.teamNickname ?? uploaderNickname;
  if (eventId) await requireTeamEvent(teamId, eventId);
  // Reject oversized files before reading even one into memory.
  for (const [index, file] of [...files, ...thumbnails].entries()) {
    const limit = index < files.length ? MAX_IMAGE_BYTES : MAX_THUMBNAIL_BYTES;
    if (file.size === 0 || file.size > limit) {
      throw new HttpError(400, "사진 용량이 너무 큽니다. 다시 압축해 올려주세요.");
    }
    fileExtension(file);
  }

  const uploadedKeys: string[] = [];
  const createdAt = Date.now();
  const values: (typeof photos.$inferInsert)[] = [];
  try {
    for (let index = 0; index < files.length; index++) {
      const original = await validateImage(files[index]);
      const id = crypto.randomUUID();
      const prefix = `teams/${teamId}/photos/${id}`;
      const filePath = `${prefix}/original.${original.extension}`;
      uploadedKeys.push(filePath);
      await imageStorage.put(filePath, original.bytes, original.mime);

      // The original is the valid thumbnail fallback until a smaller image is supplied.
      let thumbnailPath = filePath;
      if (thumbnails[index]) {
        const thumbnail = await validateImage(thumbnails[index], MAX_THUMBNAIL_BYTES);
        thumbnailPath = `${prefix}/thumbnail.${thumbnail.extension}`;
        uploadedKeys.push(thumbnailPath);
        await imageStorage.put(thumbnailPath, thumbnail.bytes, thumbnail.mime);
      }

      values.push({
        id,
        teamId,
        userId,
        filePath,
        thumbnailPath,
        fileSize: original.bytes.byteLength,
        fileType: original.mime,
        calendarDate,
        eventId,
        createdAt,
      });
    }
    await getDb().insert(photos).values(values);
  } catch (error) {
    // No row references these objects. Queue them so a failed delete is retried.
    try {
      await queueStorageDeletion(getDb(), uploadedKeys);
      await purgeStoredObjects(uploadedKeys);
    } catch (cleanupError) {
      console.error("Failed to clean up a rejected photo upload", cleanupError instanceof Error ? cleanupError.message : "unknown");
    }
    throw error;
  }

  return values.map((value) => photoView(value as PhotoRecord, displayNickname));
}

/** The uploader, or the team owner moderating the team, deletes a photo. */
export async function deletePhoto(teamId: string, photoId: string, userId: string, isTeamOwner = false): Promise<void> {
  const photo = await getPhotoRecord(teamId, photoId);
  if (photo.userId !== userId && !isTeamOwner) {
    throw new HttpError(403, "본인이 업로드한 사진만 삭제할 수 있습니다.");
  }

  // Rows go first and the objects are queued in the same transaction, so a failed
  // Storage call is retried by the scheduled cleanup instead of leaving an orphan.
  const paths = [photo.filePath, photo.thumbnailPath];
  await getDb().transaction(async (tx) => {
    await tx.delete(comments).where(and(eq(comments.photoId, photoId), eq(comments.teamId, teamId)));
    const removed = await tx.delete(photos)
      .where(and(eq(photos.id, photoId), eq(photos.teamId, teamId), isTeamOwner ? undefined : eq(photos.userId, userId)))
      .returning({ id: photos.id });
    if (!removed.length) throw new HttpError(404, "사진을 찾을 수 없습니다.");
    await queueStorageDeletion(tx, paths);
  });
  await purgeStoredObjects(paths);
}

export type AlbumFilterOptions = {
  uploaders: { userId: string; nickname: string; count: number }[];
  months: { month: string; count: number }[];
  events: { id: string; title: string; category: string; startAt: string; allDay: boolean; count: number }[];
};

/** What the album can be filtered by: uploaders, months and events that have photos. */
export async function listAlbumFilterOptions(teamId: string, offsetMinutes: number): Promise<AlbumFilterOptions> {
  const db = getDb();
  const month = sql<string>`substr(${photoDaySql(offsetMinutes * 60_000)}, 1, 7)`;
  const [uploaders, months, events] = await Promise.all([
    db.select({
      userId: photos.userId,
      nickname: sql<string>`coalesce(${teamMembers.teamNickname}, ${users.nickname})`,
      count: sql<number>`count(*)::int`,
    }).from(photos)
      .innerJoin(users, eq(users.id, photos.userId))
      .leftJoin(teamMembers, and(eq(teamMembers.teamId, photos.teamId), eq(teamMembers.userId, photos.userId)))
      .where(eq(photos.teamId, teamId))
      .groupBy(photos.userId, teamMembers.teamNickname, users.nickname)
      .orderBy(sql`count(*) desc`),
    db.select({ month, count: sql<number>`count(*)::int` }).from(photos)
      .where(eq(photos.teamId, teamId)).groupBy(sql`1`).orderBy(sql`1 desc`),
    db.select({
      id: calendarEvents.id, title: calendarEvents.title, category: calendarEvents.category,
      startAt: calendarEvents.startAt, allDay: calendarEvents.allDay, count: sql<number>`count(*)::int`,
    }).from(photos)
      .innerJoin(calendarEvents, and(eq(calendarEvents.id, photos.eventId), eq(calendarEvents.teamId, teamId)))
      .where(eq(photos.teamId, teamId))
      .groupBy(calendarEvents.id)
      .orderBy(desc(calendarEvents.startAt)),
  ]);
  return {
    uploaders,
    months,
    events: events.map(event => ({ ...event, startAt: new Date(event.startAt).toISOString() })),
  };
}
