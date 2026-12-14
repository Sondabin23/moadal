import { assertSameOrigin, errorResponse, readJson } from "@/lib/server/http";
import { answerRsvp, getRsvps } from "@/lib/server/rsvp";

type Context = { params: Promise<{ teamId: string; eventId: string }> };

// EVT-RSVP: GET ?occurrence=<ms> for a repeating event; PUT { status, occurrenceAt? }.
export async function GET(request: Request, context: Context): Promise<Response> {
  try {
    const { teamId, eventId } = await context.params;
    return Response.json(await getRsvps(teamId, eventId, new URL(request.url).searchParams.get("occurrence")));
  } catch (error) {
    return errorResponse(error);
  }
}

export async function PUT(request: Request, context: Context): Promise<Response> {
  try {
    assertSameOrigin(request);
    const { teamId, eventId } = await context.params;
    return Response.json(await answerRsvp(teamId, eventId, await readJson(request)));
  } catch (error) {
    return errorResponse(error);
  }
}
