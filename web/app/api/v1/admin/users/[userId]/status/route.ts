import { changeUserStatus, parseUserStatus } from "@/lib/server/admin";
import { requireAdmin } from "@/lib/server/auth";
import { assertSameOrigin, errorResponse, readJson } from "@/lib/server/http";

export async function POST(request: Request, context: { params: Promise<{ userId: string }> }) {
  try {
    assertSameOrigin(request);
    const actor = await requireAdmin();
    const { userId } = await context.params;
    await changeUserStatus(actor, userId, parseUserStatus(await readJson(request)));
    return Response.json({ ok: true }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return errorResponse(error);
  }
}
