import { requireUser } from "@/lib/server/auth";
import { assertSameOrigin, errorResponse } from "@/lib/server/http";
import { requireTeamMember } from "@/lib/server/permissions";
import { deleteTeam, getUserTeam } from "@/lib/server/team-service";

type Context = { params: Promise<{ teamId: string }> };

export async function GET(_request: Request, { params }: Context) {
  try {
    const user = await requireUser();
    return Response.json({ team: await getUserTeam(user, (await params).teamId) });
  } catch (error) {
    return errorResponse(error);
  }
}

// OPS: only the owner can delete the team's data.
export async function DELETE(request: Request, { params }: Context) {
  try {
    assertSameOrigin(request);
    const teamId = (await params).teamId;
    const { user } = await requireTeamMember(teamId);
    await deleteTeam(user, teamId);
    return Response.json({ ok: true });
  } catch (error) {
    return errorResponse(error);
  }
}
