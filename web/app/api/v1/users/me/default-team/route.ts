import { requireUser } from "@/lib/server/auth";
import { assertSameOrigin, errorResponse, readJson } from "@/lib/server/http";
import { setDefaultTeam } from "@/lib/server/team-service";

export async function PUT(request: Request) {
  try {
    assertSameOrigin(request);
    const user = await requireUser();
    const teamId = await setDefaultTeam(user, await readJson(request));
    return Response.json({ defaultTeamId: teamId }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return errorResponse(error);
  }
}
