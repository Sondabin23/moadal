import { requireUser } from "@/lib/server/auth";
import { deleteComment, getCommentRecord, updateComment, validateCommentContent } from "@/lib/server/comments";
import { assertSameOrigin, errorResponse, HttpError, readJson } from "@/lib/server/http";
import { requireTeamMember } from "@/lib/server/permissions";

type Context = { params: Promise<{ commentId: string }> };

async function requireCommentTeamMember(teamId: string) {
  try {
    return await requireTeamMember(teamId);
  } catch (error) {
    // An ID-only route must not disclose whether another team's comment exists.
    if (error instanceof HttpError && error.status === 403) {
      throw new HttpError(404, "댓글을 찾을 수 없습니다.");
    }
    throw error;
  }
}

// CMT-04, SEC-03/04: derive the team from the stored comment, never the client.
export async function PATCH(request: Request, context: Context): Promise<Response> {
  try {
    assertSameOrigin(request);
    await requireUser();
    const { commentId } = await context.params;
    const stored = await getCommentRecord(commentId);
    const { user, membership } = await requireCommentTeamMember(stored.teamId);
    const content = validateCommentContent(await readJson(request));
    const comment = await updateComment(stored.teamId, commentId, user.id, membership.teamNickname ?? user.nickname, content);
    return Response.json({ comment });
  } catch (error) {
    return errorResponse(error);
  }
}

export async function DELETE(request: Request, context: Context): Promise<Response> {
  try {
    assertSameOrigin(request);
    await requireUser();
    const { commentId } = await context.params;
    const stored = await getCommentRecord(commentId);
    const { user, membership } = await requireCommentTeamMember(stored.teamId);
    await deleteComment(stored.teamId, commentId, user.id, membership.role === "OWNER");
    return Response.json({ success: true });
  } catch (error) {
    return errorResponse(error);
  }
}
