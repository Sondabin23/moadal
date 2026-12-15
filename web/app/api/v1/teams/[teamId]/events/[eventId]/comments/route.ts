import { createEventComment, listEventComments } from "@/lib/server/event-board";
import { assertSameOrigin, errorResponse, readJson } from "@/lib/server/http";

type Context = { params: Promise<{ teamId: string; eventId: string }> };

// EVT-CMT: comments on an event, for current team members.
export async function GET(_request: Request, context: Context): Promise<Response> {
  try {
    const { teamId, eventId } = await context.params;
    return Response.json(await listEventComments(teamId, eventId));
  } catch (error) {
    return errorResponse(error);
  }
}

export async function POST(request: Request, context: Context): Promise<Response> {
  try {
    assertSameOrigin(request);
    const { teamId, eventId } = await context.params;
    return Response.json({ comment: await createEventComment(teamId, eventId, await readJson(request)) }, { status: 201 });
  } catch (error) {
    return errorResponse(error);
  }
}
