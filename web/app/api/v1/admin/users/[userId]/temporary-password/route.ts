import { requireAdmin } from "@/lib/server/auth";
import { assertSameOrigin, errorResponse } from "@/lib/server/http";
import { issueTemporaryPassword } from "@/lib/server/recovery";

export async function POST(request: Request, context: { params: Promise<{ userId: string }> }) {
  try {
    assertSameOrigin(request);
    const actor = await requireAdmin();
    const { userId } = await context.params;
    const temporaryPassword = await issueTemporaryPassword(actor, userId);
    return Response.json({ temporaryPassword }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return errorResponse(error);
  }
}
