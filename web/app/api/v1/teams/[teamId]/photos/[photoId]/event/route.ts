import { z } from "zod";
import { parseEventId, setPhotoEvent } from "@/lib/server/album";
import { assertSameOrigin, errorResponse, HttpError, readJson } from "@/lib/server/http";
import { requireTeamMember } from "@/lib/server/permissions";

type Context = { params: Promise<{ teamId: string; photoId: string }> };
const linkInput = z.object({ eventId: z.union([z.string(), z.null()]) }).strict();

// ALB-EVT: the uploader links a photo to a team event (or clears it with null).
export async function PUT(request: Request, context: Context): Promise<Response> {
  try {
    assertSameOrigin(request);
    const { teamId, photoId } = await context.params;
    const { user } = await requireTeamMember(teamId);
    const parsed = linkInput.safeParse(await readJson(request));
    if (!parsed.success) throw new HttpError(400, "연결할 일정을 확인해주세요.");
    const eventId = parsed.data.eventId === null ? null : parseEventId(parsed.data.eventId);
    return Response.json({ photo: await setPhotoEvent(teamId, photoId, user.id, eventId) });
  } catch (error) {
    return errorResponse(error);
  }
}
