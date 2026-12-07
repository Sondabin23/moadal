import { z } from "zod";
import { requireUser } from "@/lib/server/auth";
import { assertSameOrigin, errorResponse, HttpError, readJson } from "@/lib/server/http";
import { setInvitePermission } from "@/lib/server/team-service";

type Context = { params: Promise<{ teamId: string; userId: string }> };

export async function PATCH(request: Request, { params }: Context) {
  try {
    assertSameOrigin(request);
    const user = await requireUser();
    const parsed = z.object({ canInvite: z.boolean() }).safeParse(await readJson(request));
    if (!parsed.success) throw new HttpError(400, "초대 권한 값을 확인해주세요.");
    const { teamId, userId } = await params;
    return Response.json(await setInvitePermission(user, teamId, userId, parsed.data.canInvite));
  } catch (error) {
    return errorResponse(error);
  }
}
