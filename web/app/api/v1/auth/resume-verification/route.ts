import { findPendingVerificationUser } from "@/lib/server/auth";
import { parseLogin } from "@/lib/server/auth-service";
import { assertSameOrigin, errorResponse, HttpError, readJson } from "@/lib/server/http";
import { clearLoginFailures, consumeLoginAttempt, loginAttemptKey } from "@/lib/server/login-throttle";
import { consumeSignupAttempt } from "@/lib/server/signup-throttle";
import { issueVerificationSession } from "@/lib/server/verification-session";

/** Password-authenticated continuation for a pending signup after the browser cookie expires. */
export async function POST(request: Request) {
  try {
    assertSameOrigin(request);
    const { identifier, password } = parseLogin(await readJson(request));
    const throttleKey = await loginAttemptKey(request, identifier);
    await consumeLoginAttempt(throttleKey);
    const user = await findPendingVerificationUser(identifier, password);
    if (!user) throw new HttpError(401, "아이디 또는 비밀번호를 확인해주세요.");
    await consumeSignupAttempt(request, identifier, "resend");
    await clearLoginFailures(throttleKey);

    const response = Response.json({ method: user.verificationMethod,
      identifier: user.verificationMethod === "email" ? user.email : user.username },
    { headers: { "Cache-Control": "no-store" } });
    if (user.verificationMethod === "sms" || user.verificationMethod === "pass") {
      response.headers.append("Set-Cookie", await issueVerificationSession(user.id, request));
    }
    return response;
  } catch (error) {
    return errorResponse(error);
  }
}
