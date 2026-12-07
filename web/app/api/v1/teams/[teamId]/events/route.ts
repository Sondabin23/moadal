import { createTeamEvent, listTeamEvents } from "@/lib/server/calendar";
import { assertSameOrigin, errorResponse, readJson } from "@/lib/server/http";

type Context = { params: Promise<{ teamId: string }> };

// CAL-01/03: the optional month is YYYY-MM and includes events overlapping that month.
export async function GET(request: Request, context: Context): Promise<Response> {
  try {
    const { teamId } = await context.params;
    const query = new URL(request.url).searchParams;
    const events = await listTeamEvents(teamId, query.get("month"), query.get("from"), query.get("to"), query);
    return Response.json({ events });
  } catch (error) {
    return errorResponse(error);
  }
}

// CAL-04/06/07/08/12
export async function POST(request: Request, context: Context): Promise<Response> {
  try {
    assertSameOrigin(request);
    const { teamId } = await context.params;
    const event = await createTeamEvent(teamId, await readJson(request));
    return Response.json({ event }, { status: 201 });
  } catch (error) {
    return errorResponse(error);
  }
}
