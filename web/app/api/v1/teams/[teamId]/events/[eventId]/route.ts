import { editTeamEvent, getTeamEvent, removeTeamEvent } from "@/lib/server/calendar";
import { assertSameOrigin, errorResponse, readJson } from "@/lib/server/http";

type Context = { params: Promise<{ teamId: string; eventId: string }> };

export async function GET(_request: Request, context: Context): Promise<Response> {
  try {
    const { teamId, eventId } = await context.params;
    return Response.json({ event: await getTeamEvent(teamId, eventId) });
  } catch (error) {
    return errorResponse(error);
  }
}

// CAL-09/12, SEC-03/04
export async function PATCH(request: Request, context: Context): Promise<Response> {
  try {
    assertSameOrigin(request);
    const { teamId, eventId } = await context.params;
    const event = await editTeamEvent(teamId, eventId, await readJson(request));
    return Response.json({ event });
  } catch (error) {
    return errorResponse(error);
  }
}

// CAL-10/12, SEC-03/04
export async function DELETE(request: Request, context: Context): Promise<Response> {
  try {
    assertSameOrigin(request);
    const { teamId, eventId } = await context.params;
    await removeTeamEvent(teamId, eventId);
    return Response.json({ success: true });
  } catch (error) {
    return errorResponse(error);
  }
}
