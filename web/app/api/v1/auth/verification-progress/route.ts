import { getVerificationUser } from "@/lib/server/verification-session";
import { errorResponse } from "@/lib/server/http";

export async function GET(request: Request) {
  try {
    const user = await getVerificationUser(request);
    return Response.json(user ? { method: user.verificationMethod, identifier: user.username } : { method: null },
      { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return errorResponse(error);
  }
}
