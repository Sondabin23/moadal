import { z } from "zod";
import { parseCalendarDate, setCalendarCover } from "@/lib/server/album";
import { assertSameOrigin, errorResponse, HttpError, readJson } from "@/lib/server/http";
import { requireTeamMember } from "@/lib/server/permissions";

type Context = { params: Promise<{ teamId: string; photoId: string }> };
const coverInput = z.object({ day: z.string(), offsetMinutes: z.number().int().min(-840).max(840) });

export async function PUT(request: Request, context: Context): Promise<Response> {
  try {
    assertSameOrigin(request);
    const { teamId, photoId } = await context.params;
    await requireTeamMember(teamId);
    const parsed = coverInput.safeParse(await readJson(request));
    if (!parsed.success) throw new HttpError(400, "대표 사진의 날짜를 확인해주세요.");
    const day = parseCalendarDate(parsed.data.day);
    if (!day) throw new HttpError(400, "대표 사진의 날짜를 확인해주세요.");
    return Response.json({ photo: await setCalendarCover(teamId, photoId, day, parsed.data.offsetMinutes) });
  } catch (error) {
    return errorResponse(error);
  }
}
