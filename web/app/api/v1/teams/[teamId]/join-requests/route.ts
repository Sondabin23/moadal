import { requireUser } from "@/lib/server/auth";
import { errorResponse } from "@/lib/server/http";
import { listPendingJoinRequests } from "@/lib/server/join-requests";

type Context = { params: Promise<{ teamId: string }> };

export async function GET(_request: Request, { params }: Context) {
  try {
    const user = await requireUser();
    return Response.json({ requests: await listPendingJoinRequests(user, (await params).teamId) });
  } catch (error) {
    return errorResponse(error);
  }
}
