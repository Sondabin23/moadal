import { isEmailVerificationConfigured } from "@/lib/server/email-verification";
import { isPassConfigured, isSmsConfigured } from "@/lib/server/identity-providers";

/** Show only verification methods that can actually complete in this deployment. */
export async function GET() {
  return Response.json({
    email: isEmailVerificationConfigured(),
    sms: isSmsConfigured(),
    pass: isPassConfigured(),
  }, { headers: { "Cache-Control": "no-store" } });
}
