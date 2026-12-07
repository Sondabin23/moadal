import { requireUser } from "@/lib/server/auth";
import { errorResponse } from "@/lib/server/http";
import { pushConfig } from "@/lib/server/notifications";

export async function GET(): Promise<Response> {
  try {
    await requireUser();
    return Response.json(pushConfig(), { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return errorResponse(error);
  }
}
