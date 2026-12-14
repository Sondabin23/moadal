import { requireUser } from "@/lib/server/auth";
import { assertSameOrigin, errorResponse } from "@/lib/server/http";
import { transferOwnership } from "@/lib/server/team-service";

type Context = { params: Promise<{ teamId: string; userId: string }> };

// TEAM-OWNER: POST makes {userId} the team owner; the caller must be the current owner.
export async function POST(request: Request, { params }: Context) {
  try {
    assertSameOrigin(request);
    const user = await requireUser();
    const { teamId, userId } = await params;
    return Response.json(await transferOwnership(user, teamId, userId));
  } catch (error) {
    return errorResponse(error);
  }
}
