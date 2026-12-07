import { createUser, parseSignup } from "@/lib/server/auth-service";
import { assertEmailVerificationConfigured, issueEmailVerificationToken, sendEmailVerification } from "@/lib/server/email-verification";
import { consumeSignupAttempt } from "@/lib/server/signup-throttle";
import { assertPassConfigured, assertSmsConfigured } from "@/lib/server/identity-providers";
import { assertSameOrigin, errorResponse, readJson } from "@/lib/server/http";
import { issueVerificationSession } from "@/lib/server/verification-session";

// AUTH-01..04
export async function POST(request: Request) {
  try {
    assertSameOrigin(request);
    const input = parseSignup(await readJson(request));
    // Each option has only its own provider as a prerequisite.
    if (input.verificationMethod === "email") assertEmailVerificationConfigured();
    if (input.verificationMethod === "sms") assertSmsConfigured();
    if (input.verificationMethod === "pass") assertPassConfigured();
    const identifier = input.verificationMethod === "email" ? input.email : input.username;
    await consumeSignupAttempt(request, identifier, "signup");
    const user = await createUser(input);
    if (input.verificationMethod === "password") {
      return Response.json({ verificationRequired: false, method: "password", identifier },
        { status: 201, headers: { "Cache-Control": "no-store" } });
    }
    const response = Response.json({ verificationRequired: true, method: input.verificationMethod, identifier },
      { status: 202, headers: { "Cache-Control": "no-store" } });
    if (!user) return response;
    if (input.verificationMethod === "email") {
      const token = await issueEmailVerificationToken(user.id);
      await sendEmailVerification(user.email, token, request);
    } else {
      response.headers.append("Set-Cookie", await issueVerificationSession(user.id, request));
    }
    return response;
  } catch (error) {
    return errorResponse(error);
  }
}
