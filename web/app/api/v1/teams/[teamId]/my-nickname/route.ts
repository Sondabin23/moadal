import { requireTeamMember } from "@/lib/server/permissions";
import { assertSameOrigin, errorResponse, readJson } from "@/lib/server/http";
import { updateMyTeamNickname } from "@/lib/server/team-service";

type Context = { params: Promise<{ teamId: string }> };

export async function PATCH(request: Request, { params }: Context) {
  try {
    assertSameOrigin(request);
    const teamId = (await params).teamId;
    const { user } = await requireTeamMember(teamId);
    const team = await updateMyTeamNickname(user, teamId, await readJson(request));
    return Response.json({ team });
  } catch (error) {
    return errorResponse(error);
  }
}
