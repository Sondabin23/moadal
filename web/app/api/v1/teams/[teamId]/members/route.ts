import { errorResponse } from "@/lib/server/http";
import { requireTeamMember } from "@/lib/server/permissions";
import { getMembers } from "@/lib/server/team-service";

type Context = { params: Promise<{ teamId: string }> };

// MEM-01
export async function GET(_request: Request, { params }: Context) {
  try {
    const teamId = (await params).teamId;
    await requireTeamMember(teamId);
    return Response.json({ members: await getMembers(teamId) });
  } catch (error) {
    return errorResponse(error);
  }
}
