import { beginPass } from "@/lib/server/second-factor";
import { assertSameOrigin, errorResponse } from "@/lib/server/http";

export async function POST(request: Request) {
  try {
    assertSameOrigin(request);
    return Response.json(await beginPass(request), { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return errorResponse(error);
  }
}
