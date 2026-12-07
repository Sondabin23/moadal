import { requireUser } from "@/lib/server/auth";
import { errorResponse } from "@/lib/server/http";
import { listMyJoinRequests } from "@/lib/server/join-requests";

export async function GET() {
  try {
    const user = await requireUser();
    return Response.json({ requests: await listMyJoinRequests(user) });
  } catch (error) {
    return errorResponse(error);
  }
}
