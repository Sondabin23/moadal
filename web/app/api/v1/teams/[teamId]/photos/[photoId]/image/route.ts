import { getPhotoRecord } from "@/lib/server/album";
import { errorResponse, HttpError } from "@/lib/server/http";
import { requireTeamMember } from "@/lib/server/permissions";
import { imageStorage } from "@/lib/server/storage";

type Context = { params: Promise<{ teamId: string; photoId: string }> };

const EXTENSIONS: Record<string, string> = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp" };

function photoFileName(photo: { id: string; calendarDate: string | null; createdAt: number }, contentType: string): string {
  const day = photo.calendarDate ?? new Date(photo.createdAt).toISOString().slice(0, 10);
  return `moadal-${day}-${photo.id.replace(/[^a-zA-Z0-9]/g, "").slice(0, 8)}.${EXTENSIONS[contentType] ?? "img"}`;
}

// IMG-01, ALB-08: private Storage objects are only served after a fresh team check.
export async function GET(request: Request, context: Context): Promise<Response> {
  try {
    const { teamId, photoId } = await context.params;
    await requireTeamMember(teamId);
    const query = new URL(request.url).searchParams;
    const variant = query.get("variant");
    if (variant !== null && variant !== "thumbnail") {
      throw new HttpError(400, "지원하지 않는 이미지 형식입니다.");
    }
    // ALB-DL: `download=1` saves the original under a dated ASCII file name.
    const download = query.get("download") === "1" && variant === null;
    const photo = await getPhotoRecord(teamId, photoId);
    const key = variant === "thumbnail" ? photo.thumbnailPath : photo.filePath;
    const object = await imageStorage.get(key);
    if (!object) throw new HttpError(404, "이미지를 찾을 수 없습니다.");
    if (object.bytes.byteLength > 4 * 1024 * 1024) {
      throw new HttpError(413, "이미지 용량이 너무 큽니다. 관리자에게 문의해주세요.");
    }
    return new Response(object.bytes, {
      headers: {
        ...(download ? { "Content-Disposition": `attachment; filename="${photoFileName(photo, object.contentType)}"` } : {}),
        "Content-Type": object.contentType,
        "Content-Length": String(object.bytes.byteLength),
        "Cache-Control": "private, no-store",
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch (error) {
    return errorResponse(error);
  }
}
