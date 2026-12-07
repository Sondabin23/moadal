import { assertSameOrigin, errorResponse } from "@/lib/server/http";
import { requireTeamMember } from "@/lib/server/permissions";
import { regenerateInviteCode } from "@/lib/server/team-service";

type Context = { params: Promise<{ teamId: string }> };

export async function POST(request: Request, { params }: Context) {
  try {
    assertSameOrigin(request);
    const teamId = (await params).teamId;
    const { user } = await requireTeamMember(teamId);
    return Response.json({ team: await regenerateInviteCode(user, teamId) });
  } catch (error) {
    return errorResponse(error);
  }
}
