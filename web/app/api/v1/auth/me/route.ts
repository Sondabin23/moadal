import { getCurrentSession, publicUser } from "@/lib/server/auth";
import { errorResponse, HttpError } from "@/lib/server/http";

export async function GET() {
  try {
    const session = await getCurrentSession();
    if (!session) throw new HttpError(401, "로그인이 필요합니다.");
    return Response.json({ user: publicUser(session.user), expiresAt: session.expiresAt });
  } catch (error) {
    return errorResponse(error);
  }
}
