import { listPhotos, parseCalendarDate, parsePhotoCalendarRange, parsePhotoRange, uploadPhotos } from "@/lib/server/album";
import { assertSameOrigin, errorResponse, readImageForm } from "@/lib/server/http";
import { requireTeamMember } from "@/lib/server/permissions";

type Context = { params: Promise<{ teamId: string }> };

// ALB-01, SEC-02/04
export async function GET(request: Request, context: Context): Promise<Response> {
  try {
    const { teamId } = await context.params;
    await requireTeamMember(teamId);
    const query = new URL(request.url).searchParams;
    const range = parsePhotoRange(query.get("from"), query.get("to"));
    const calendarDay = parseCalendarDate(query.get("day"));
    const calendarRange = parsePhotoCalendarRange(query.get("calendarFrom"), query.get("calendarTo"));
    return Response.json({ photos: await listPhotos(teamId, range, calendarDay, calendarRange) });
  } catch (error) {
    return errorResponse(error);
  }
}

// ALB-02..05: multipart fields `files` (1..10) and optional `thumbnails`.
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
