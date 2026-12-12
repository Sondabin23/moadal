import { errorResponse } from "@/lib/server/http";
import { getTeamMemories, parseMemoryDate, parseOffsetMinutes } from "@/lib/server/memories";

type Context = { params: Promise<{ teamId: string }> };

// HOME-MEM: `date` is the member's local YYYY-MM-DD; `offsetMinutes` is Date#getTimezoneOffset().
export async function GET(request: Request, context: Context): Promise<Response> {
  try {
    const { teamId } = await context.params;
    const query = new URL(request.url).searchParams;
    const date = parseMemoryDate(query.get("date"));
    const offsetMinutes = parseOffsetMinutes(query.get("offsetMinutes"));
    return Response.json({ date, memories: await getTeamMemories(teamId, date, offsetMinutes) });
  } catch (error) {
    return errorResponse(error);
  }
}
