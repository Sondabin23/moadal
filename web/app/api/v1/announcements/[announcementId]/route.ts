import { requireAdmin } from "@/lib/server/auth";
import { ANNOUNCEMENT_REQUEST_MAX_BYTES, deleteAnnouncement, editAnnouncement } from "@/lib/server/announcements";
import { assertSameOrigin, errorResponse, readJson } from "@/lib/server/http";

type Context = { params: Promise<{ announcementId: string }> };

export async function PATCH(request: Request, context: Context): Promise<Response> {
  try {
    assertSameOrigin(request);
    const actor = await requireAdmin();
    const { announcementId } = await context.params;
    const announcement = await editAnnouncement(actor, announcementId, await readJson(request, ANNOUNCEMENT_REQUEST_MAX_BYTES));
    return Response.json({ announcement }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return errorResponse(error);
  }
}

export async function DELETE(request: Request, context: Context): Promise<Response> {
  try {
    assertSameOrigin(request);
    const actor = await requireAdmin();
    const { announcementId } = await context.params;
    await deleteAnnouncement(actor, announcementId);
    return Response.json({ success: true }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return errorResponse(error);
  }
}
