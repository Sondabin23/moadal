import { deletePhoto, getPhoto } from "@/lib/server/album";
import { assertSameOrigin, errorResponse } from "@/lib/server/http";
import { requireTeamMember } from "@/lib/server/permissions";

type Context = { params: Promise<{ teamId: string; photoId: string }> };

// ALB-07, SEC-04
export async function GET(_request: Request, context: Context): Promise<Response> {
  try {
    const { teamId, photoId } = await context.params;
    await requireTeamMember(teamId);
    return Response.json({ photo: await getPhoto(teamId, photoId) });
  } catch (error) {
    return errorResponse(error);
  }
}

// ALB-09/11: only the uploader may remove their photo and its comments.
export async function DELETE(request: Request, context: Context): Promise<Response> {
  try {
    assertSameOrigin(request);
    const { teamId, photoId } = await context.params;
    const { user, membership } = await requireTeamMember(teamId);
    await deletePhoto(teamId, photoId, user.id, membership.role === "OWNER");
    return Response.json({ success: true });
  } catch (error) {
    return errorResponse(error);
  }
}
