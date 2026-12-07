import { createComment, listComments, validateCommentContent } from "@/lib/server/comments";
import { assertSameOrigin, errorResponse, readJson } from "@/lib/server/http";
import { requireTeamMember } from "@/lib/server/permissions";

type Context = { params: Promise<{ teamId: string; photoId: string }> };

// CMT-03, SEC-04
export async function GET(request: Request, context: Context): Promise<Response> {
  try {
    const { teamId, photoId } = await context.params;
    await requireTeamMember(teamId);
    const cursor = new URL(request.url).searchParams.get("cursor");
    return Response.json(await listComments(teamId, photoId, cursor));
  } catch (error) {
    return errorResponse(error);
  }
}

// CMT-01/02: the photo must belong to the caller's team.
export async function POST(request: Request, context: Context): Promise<Response> {
  try {
    assertSameOrigin(request);
    const { teamId, photoId } = await context.params;
    const { user, membership } = await requireTeamMember(teamId);
    const content = validateCommentContent(await readJson(request));
    const comment = await createComment(teamId, photoId, user.id, membership.teamNickname ?? user.nickname, content);
    return Response.json({ comment }, { status: 201 });
  } catch (error) {
    return errorResponse(error);
  }
}
