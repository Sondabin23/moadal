import { listAlbumPage, listEventPhotos, listPhotos, parseAlbumFilters, parseCalendarDate, parseEventId, parsePhotoCalendarRange, parsePhotoRange, uploadPhotos } from "@/lib/server/album";
import { assertSameOrigin, errorResponse, HttpError, readImageForm } from "@/lib/server/http";
import { requireTeamMember } from "@/lib/server/permissions";

type Context = { params: Promise<{ teamId: string }> };

// ALB-01, SEC-02/04
export async function GET(request: Request, context: Context): Promise<Response> {
  try {
    const { teamId } = await context.params;
    await requireTeamMember(teamId);
    const query = new URL(request.url).searchParams;
    const eventId = parseEventId(query.get("eventId"));
    if (eventId) {
      if (["from", "to", "day", "calendarFrom", "calendarTo"].some(key => query.has(key))) {
        throw new HttpError(400, "일정별 사진 조회에는 날짜 조건을 함께 사용할 수 없습니다.");
      }
      return Response.json({ photos: await listEventPhotos(teamId, eventId) });
    }
    // ALB-PAGE: with no date filter the album is paged (60 per page, ?cursor= for more).
    // ALB-FILTER: ?uploader=, ?month=YYYY-MM&offsetMinutes= and ?event= narrow the album.
    if (!["from", "to", "day", "calendarFrom", "calendarTo"].some(key => query.has(key))) {
      return Response.json(await listAlbumPage(teamId, query.get("cursor"), parseAlbumFilters(query)));
    }
    const range = parsePhotoRange(query.get("from"), query.get("to"));
    const calendarDay = parseCalendarDate(query.get("day"));
    const calendarRange = parsePhotoCalendarRange(query.get("calendarFrom"), query.get("calendarTo"));
    return Response.json({ photos: await listPhotos(teamId, range, calendarDay, calendarRange) });
  } catch (error) {
    return errorResponse(error);
  }
}

// ALB-02..05: multipart fields `files` (1..10), optional `thumbnails`, `calendarDate` and `eventId`.
export async function POST(request: Request, context: Context): Promise<Response> {
  try {
    assertSameOrigin(request);
    const { teamId } = await context.params;
    const { user } = await requireTeamMember(teamId);
    const form = await readImageForm(request);
    const photos = await uploadPhotos(teamId, user.id, user.nickname, form);
    return Response.json({ photos }, { status: 201 });
  } catch (error) {
    return errorResponse(error);
  }
}
