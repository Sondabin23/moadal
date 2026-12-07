import { eq } from "drizzle-orm";
import { z } from "zod";
import { getDb } from "@/db";
import { users } from "@/db/schema";
import {
  assertEmailVerificationConfigured,
  issueEmailVerificationToken,
  sendEmailVerification,
} from "@/lib/server/email-verification";
import { assertSameOrigin, errorResponse, HttpError, readJson } from "@/lib/server/http";
import { consumeSignupAttempt } from "@/lib/server/signup-throttle";

const schema = z.object({ email: z.string().trim().toLowerCase().email().max(254) });

export async function POST(request: Request) {
  try {
    assertSameOrigin(request);
    const parsed = schema.safeParse(await readJson(request));
    if (!parsed.success) throw new HttpError(400, "이메일 주소를 확인해주세요.");
    assertEmailVerificationConfigured();
    await consumeSignupAttempt(request, parsed.data.email, "resend");
    const [user] = await getDb().select({ id: users.id, email: users.email, emailVerifiedAt: users.emailVerifiedAt,
      verificationMethod: users.verificationMethod })
      .from(users).where(eq(users.email, parsed.data.email)).limit(1);
    if (user?.verificationMethod === "email" && user.emailVerifiedAt === null) {
      const token = await issueEmailVerificationToken(user.id);
      try {
        await sendEmailVerification(user.email, token, request);
      } catch (error) {
        // Keep the public response indistinguishable from an unknown/verified address.
        if (!(error instanceof HttpError && error.status === 503)) throw error;
      }
    }
    return Response.json({ sent: true }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return errorResponse(error);
  }
}
