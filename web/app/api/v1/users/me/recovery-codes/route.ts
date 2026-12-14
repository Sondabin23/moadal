import { requireUser, verifyPassword } from "@/lib/server/auth";
import { assertSameOrigin, errorResponse, HttpError, readJson } from "@/lib/server/http";
import { getRecoveryStatus, regenerateRecoveryCodes } from "@/lib/server/recovery";
import { consumePasswordChangeAttempt } from "@/lib/server/signup-throttle";

const noStore = { "Cache-Control": "no-store" };

export async function GET() {
  try {
    return Response.json(await getRecoveryStatus(await requireUser()), { headers: noStore });
  } catch (error) {
    return errorResponse(error);
  }
}

// New codes need the current password, so an unattended open session cannot take over recovery.
export async function POST(request: Request) {
  try {
    assertSameOrigin(request);
    const user = await requireUser();
    const body = await readJson(request);
    const password = typeof body === "object" && body !== null && "password" in body
      ? (body as { password: unknown }).password : undefined;
    if (typeof password !== "string" || !password || password.length > 128) {
      throw new HttpError(400, "현재 비밀번호를 입력해주세요.");
    }
    await consumePasswordChangeAttempt(request, user.id);
    if (!(await verifyPassword(password, user.passwordHash))) throw new HttpError(401, "현재 비밀번호를 확인해주세요.");
    const codes = await regenerateRecoveryCodes(user);
    return Response.json({ codes }, { headers: noStore });
  } catch (error) {
    return errorResponse(error);
  }
}
