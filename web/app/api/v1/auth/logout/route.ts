import { destroyCurrentSession, expiredSessionCookie } from "@/lib/server/auth";
import { assertSameOrigin, errorResponse } from "@/lib/server/http";

// AUTH-11
export async function POST(request: Request) {
  try {
    assertSameOrigin(request);
    await destroyCurrentSession();
    const response = Response.json({ ok: true });
    response.headers.append("Set-Cookie", expiredSessionCookie(request));
    return response;
  } catch (error) {
    return errorResponse(error);
  }
}
