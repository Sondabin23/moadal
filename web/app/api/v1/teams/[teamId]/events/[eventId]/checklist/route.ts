import { addChecklistItem, listChecklist } from "@/lib/server/event-board";
import { assertSameOrigin, errorResponse, readJson } from "@/lib/server/http";

type Context = { params: Promise<{ teamId: string; eventId: string }> };

// EVT-TODO: the event's shared checklist.
export async function GET(_request: Request, context: Context): Promise<Response> {
  try {
    const { teamId, eventId } = await context.params;
    return Response.json(await listChecklist(teamId, eventId));
  } catch (error) {
    return errorResponse(error);
  }
}

export async function POST(request: Request, context: Context): Promise<Response> {
  try {
    assertSameOrigin(request);
    const { teamId, eventId } = await context.params;
    return Response.json(await addChecklistItem(teamId, eventId, await readJson(request)), { status: 201 });
  } catch (error) {
    return errorResponse(error);
  }
}
