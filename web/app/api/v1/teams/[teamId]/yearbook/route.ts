import { errorResponse, HttpError } from "@/lib/server/http";
import { parseOffsetMinutes } from "@/lib/server/memories";
import { requireTeamMember } from "@/lib/server/permissions";
import { getYearbook, getYearbookMonthPhotos, parseMonth, parseYear } from "@/lib/server/yearbook";

type Context = { params: Promise<{ teamId: string }> };

// YEAR-01: `offsetMinutes` is Date#getTimezoneOffset(); with `month`, one month's photos.
export async function GET(request: Request, context: Context): Promise<Response> {
  try {
    const { teamId } = await context.params;
    await requireTeamMember(teamId);
    const query = new URL(request.url).searchParams;
    const offsetMinutes = parseOffsetMinutes(query.get("offsetMinutes"));
    const year = parseYear(query.get("year"));
    const month = parseMonth(query.get("month"));
    if (month !== null) {
      if (year === null) throw new HttpError(400, "연도를 확인해주세요.");
      return Response.json(await getYearbookMonthPhotos(teamId, year, month, offsetMinutes));
    }
    return Response.json(await getYearbook(teamId, year, offsetMinutes));
  } catch (error) {
    return errorResponse(error);
  }
}
