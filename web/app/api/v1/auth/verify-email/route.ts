import { verifyEmail } from "@/lib/server/email-verification";
import { assertSameOrigin, errorResponse, readJson } from "@/lib/server/http";

export async function POST(request: Request) {
  try {
    assertSameOrigin(request);
    const result = await verifyEmail(await readJson(request));
    return Response.json({ verified: true, method: result.method, email: result.email },
      { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return errorResponse(error);
  }
}
