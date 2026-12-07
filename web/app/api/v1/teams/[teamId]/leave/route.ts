import { requireUser } from "@/lib/server/auth";
import { assertSameOrigin, errorResponse } from "@/lib/server/http";
import { leaveTeam } from "@/lib/server/team-service";

type Context = { params: Promise<{ teamId: string }> };

// MEM-03..04
export async function POST(request: Request, { params }: Context) {
  try {
    assertSameOrigin(request);
    const user = await requireUser();
    await leaveTeam(user, (await params).teamId);
    return Response.json({ ok: true });
  } catch (error) {
    return errorResponse(error);
  }
}
