import { requireUser } from "@/lib/server/auth";
import { assertSameOrigin, errorResponse } from "@/lib/server/http";
import { decideJoinRequest } from "@/lib/server/join-requests";

type Context = { params: Promise<{ teamId: string; requestId: string }> };

export async function POST(request: Request, { params }: Context) {
  try {
    assertSameOrigin(request);
    const user = await requireUser();
    const { teamId, requestId } = await params;
    await decideJoinRequest(user, teamId, requestId, "approve");
    return Response.json({ ok: true });
  } catch (error) {
    return errorResponse(error);
  }
}
