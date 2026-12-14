import { errorResponse } from "@/lib/server/http";
import { requireTeamMember } from "@/lib/server/permissions";
import { getTeamUsage } from "@/lib/server/usage";

type Context = { params: Promise<{ teamId: string }> };

// USAGE-01: any member can see how much the team stores.
export async function GET(_request: Request, context: Context): Promise<Response> {
  try {
    const { teamId } = await context.params;
    await requireTeamMember(teamId);
    return Response.json(await getTeamUsage(teamId), { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return errorResponse(error);
  }
}
