import { createSession, publicUser } from "@/lib/server/auth";
import { authenticatePassword } from "@/lib/server/auth-service";
import { assertSameOrigin, errorResponse } from "@/lib/server/http";

// AUTH-07..10
export async function POST(request: Request) {
  try {
    assertSameOrigin(request);
    const user = await authenticatePassword(request);
    const response = Response.json({ user: publicUser(user) });
    response.headers.append("Set-Cookie", await createSession(user.id, request));
    return response;
  } catch (error) {
    return errorResponse(error);
  }
}
