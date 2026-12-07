import { requestSmsCode } from "@/lib/server/second-factor";
import { assertSameOrigin, errorResponse, readJson } from "@/lib/server/http";

export async function POST(request: Request) {
  try {
    assertSameOrigin(request);
    await requestSmsCode(request, await readJson(request));
    return Response.json({ sent: true }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return errorResponse(error);
  }
}
