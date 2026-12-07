import { confirmSmsCode } from "@/lib/server/second-factor";
import { finishVerification } from "@/lib/server/verification-session";
import { assertSameOrigin, errorResponse, readJson } from "@/lib/server/http";

export async function POST(request: Request) {
  try {
    assertSameOrigin(request);
    const userId = await confirmSmsCode(request, await readJson(request));
    const response = Response.json({ verified: true }, { headers: { "Cache-Control": "no-store" } });
    response.headers.append("Set-Cookie", await finishVerification(userId, request));
    return response;
  } catch (error) {
    return errorResponse(error);
  }
}
