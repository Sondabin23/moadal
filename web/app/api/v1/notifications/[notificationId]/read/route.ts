import { requireUser } from "@/lib/server/auth";
import { assertSameOrigin, errorResponse } from "@/lib/server/http";
import { markMyNotificationRead } from "@/lib/server/notifications";

type Context = { params: Promise<{ notificationId: string }> };

export async function PATCH(request: Request, context: Context): Promise<Response> {
  try {
    assertSameOrigin(request);
    const user = await requireUser();
    const { notificationId } = await context.params;
    return Response.json({ notification: await markMyNotificationRead(user, notificationId) });
  } catch (error) {
    return errorResponse(error);
  }
}
