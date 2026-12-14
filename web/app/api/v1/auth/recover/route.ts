import { assertSameOrigin, errorResponse, readJson } from "@/lib/server/http";
import { resetPasswordWithRecoveryCode } from "@/lib/server/recovery";

// Password reset with a one-time recovery code; the user signs in again afterwards.
export async function POST(request: Request) {
  try {
    assertSameOrigin(request);
    await resetPasswordWithRecoveryCode(request, await readJson(request));
    return Response.json({ ok: true }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return errorResponse(error);
  }
}
