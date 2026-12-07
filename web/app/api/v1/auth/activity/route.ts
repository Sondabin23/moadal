import { refreshCurrentSessionActivity } from "@/lib/server/auth";
import { assertSameOrigin, errorResponse } from "@/lib/server/http";

export async function POST(request: Request) {
  try {
    assertSameOrigin(request);
    return Response.json(await refreshCurrentSessionActivity());
  } catch (error) {
    return errorResponse(error);
  }
}
