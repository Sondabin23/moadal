import { requireUser } from "@/lib/server/auth";
import { assertSameOrigin, errorResponse, readJson } from "@/lib/server/http";
import { createTeam, getUserTeams, parseTeamName } from "@/lib/server/team-service";

// TEAM-01..03, TEAM-12..14
export async function GET() {
  try {
    const user = await requireUser();
    return Response.json({ teams: await getUserTeams(user) });
  } catch (error) {
    return errorResponse(error);
  }
}

export async function POST(request: Request) {
  try {
    assertSameOrigin(request);
    const user = await requireUser();
    const name = parseTeamName(await readJson(request));
    return Response.json({ team: await createTeam(user, name) }, { status: 201 });
  } catch (error) {
    return errorResponse(error);
  }
}
