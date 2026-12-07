import { requireUser } from "@/lib/server/auth";
import { assertSameOrigin, errorResponse, readJson } from "@/lib/server/http";
import { requestJoinTeam } from "@/lib/server/join-requests";
import { consumeTeamInviteAttempt } from "@/lib/server/signup-throttle";
import { parseInviteCode } from "@/lib/server/team-service";

// TEAM-07..11
export async function POST(request: Request) {
  try {
    assertSameOrigin(request);
    const user = await requireUser();
    await consumeTeamInviteAttempt(request, user.id);
    const code = parseInviteCode(await readJson(request));
    return Response.json({ request: await requestJoinTeam(user, code) }, { status: 202 });
  } catch (error) {
    return errorResponse(error);
  }
}
