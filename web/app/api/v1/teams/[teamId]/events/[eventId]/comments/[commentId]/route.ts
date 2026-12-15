import { deleteEventComment, updateEventComment } from "@/lib/server/event-board";
import { assertSameOrigin, errorResponse, readJson } from "@/lib/server/http";

type Context = { params: Promise<{ teamId: string; eventId: string; commentId: string }> };

// EVT-CMT: the author edits; the author or the team owner deletes.
export async function PATCH(request: Request, context: Context): Promise<Response> {
  try {
    assertSameOrigin(request);
    const { teamId, eventId, commentId } = await context.params;
    return Response.json({ comment: await updateEventComment(teamId, eventId, commentId, await readJson(request)) });
  } catch (error) {
    return errorResponse(error);
  }
}

export async function DELETE(request: Request, context: Context): Promise<Response> {
  try {
    assertSameOrigin(request);
    const { teamId, eventId, commentId } = await context.params;
    await deleteEventComment(teamId, eventId, commentId);
    return Response.json({ ok: true });
  } catch (error) {
    return errorResponse(error);
  }
}
