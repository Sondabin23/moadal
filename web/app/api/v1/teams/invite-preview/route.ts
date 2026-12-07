import { requireUser } from "@/lib/server/auth";
import { errorResponse } from "@/lib/server/http";
import { consumeTeamInviteAttempt } from "@/lib/server/signup-throttle";
import { parseInviteCode, previewInvite } from "@/lib/server/team-service";

// TEAM-07..08: show only the name and member count before joining.
export async function GET(request: Request) {
  try {
    const user = await requireUser();
    await consumeTeamInviteAttempt(request, user.id);
    const code = parseInviteCode({ code: new URL(request.url).searchParams.get("code") });
    return Response.json({ team: await previewInvite(code) });
  } catch (error) {
    return errorResponse(error);
  }
}
