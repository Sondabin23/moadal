import { requireUser } from "@/lib/server/auth";
import { assertSameOrigin, errorResponse, readJson } from "@/lib/server/http";
import { removePushSubscription, savePushSubscription } from "@/lib/server/notifications";

export async function POST(request: Request): Promise<Response> {
  try {
    assertSameOrigin(request);
    const user = await requireUser();
    await savePushSubscription(user, await readJson(request));
    return Response.json({ ok: true }, { status: 201 });
  } catch (error) {
    return errorResponse(error);
  }
}

export async function DELETE(request: Request): Promise<Response> {
  try {
    assertSameOrigin(request);
    const user = await requireUser();
    await removePushSubscription(user, await readJson(request));
    return Response.json({ ok: true });
  } catch (error) {
    return errorResponse(error);
  }
}
