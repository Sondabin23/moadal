import { listAlbumFilterOptions } from "@/lib/server/album";
import { errorResponse } from "@/lib/server/http";
import { parseOffsetMinutes } from "@/lib/server/memories";
import { requireTeamMember } from "@/lib/server/permissions";

type Context = { params: Promise<{ teamId: string }> };

// ALB-FILTER: uploaders, months (local day, ?offsetMinutes=) and events that have photos.
export async function GET(request: Request, context: Context): Promise<Response> {
  try {
    const { teamId } = await context.params;
    await requireTeamMember(teamId);
    const offsetMinutes = parseOffsetMinutes(new URL(request.url).searchParams.get("offsetMinutes"));
    return Response.json(await listAlbumFilterOptions(teamId, offsetMinutes));
  } catch (error) {
    return errorResponse(error);
  }
}
