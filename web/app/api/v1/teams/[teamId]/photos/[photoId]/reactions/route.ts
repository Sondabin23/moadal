import { assertSameOrigin, errorResponse, readJson } from "@/lib/server/http";
import { requireTeamMember } from "@/lib/server/permissions";
import { getPhotoReactions, setPhotoReaction } from "@/lib/server/reactions";

type Context = { params: Promise<{ teamId: string; photoId: string }> };

export async function GET(_request: Request, context: Context) {
  try {
    const { teamId, photoId } = await context.params;
    const { user } = await requireTeamMember(teamId);
    return Response.json(await getPhotoReactions(teamId, photoId, user.id));
  } catch (error) {
    return errorResponse(error);
  }
}

export async function PUT(request: Request, context: Context) {
  try {
    assertSameOrigin(request);
    const { teamId, photoId } = await context.params;
    const { user } = await requireTeamMember(teamId);
    return Response.json(await setPhotoReaction(teamId, photoId, user.id, await readJson(request)));
  } catch (error) {
    return errorResponse(error);
  }
}
