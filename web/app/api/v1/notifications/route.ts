import { requireUser } from "@/lib/server/auth";
import { errorResponse } from "@/lib/server/http";
import { listMyNotifications } from "@/lib/server/notifications";

export async function GET(): Promise<Response> {
  try {
    const user = await requireUser();
    return Response.json(await listMyNotifications(user), { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return errorResponse(error);
  }
}
