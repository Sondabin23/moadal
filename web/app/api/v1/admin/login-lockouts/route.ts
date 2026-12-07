import { requireAdmin } from "@/lib/server/auth";
import { getActiveLoginLockouts } from "@/lib/server/admin";
import { errorResponse } from "@/lib/server/http";

export async function GET() {
  try {
    await requireAdmin();
    return Response.json(await getActiveLoginLockouts(), { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return errorResponse(error);
  }
}
