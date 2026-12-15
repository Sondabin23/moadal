import { deleteChecklistItem, updateChecklistItem } from "@/lib/server/event-board";
import { assertSameOrigin, errorResponse, readJson } from "@/lib/server/http";

type Context = { params: Promise<{ teamId: string; eventId: string; itemId: string }> };

// EVT-TODO: PATCH { done?, assigneeId?, title? }; DELETE by creator, event author or owner.
export async function PATCH(request: Request, context: Context): Promise<Response> {
  try {
    assertSameOrigin(request);
    const { teamId, eventId, itemId } = await context.params;
    return Response.json(await updateChecklistItem(teamId, eventId, itemId, await readJson(request)));
  } catch (error) {
    return errorResponse(error);
  }
}

export async function DELETE(request: Request, context: Context): Promise<Response> {
  try {
    assertSameOrigin(request);
    const { teamId, eventId, itemId } = await context.params;
    return Response.json(await deleteChecklistItem(teamId, eventId, itemId));
  } catch (error) {
    return errorResponse(error);
  }
}
