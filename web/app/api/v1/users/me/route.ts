import { eq } from "drizzle-orm";
import { z } from "zod";
import { getDb } from "@/db";
import { users } from "@/db/schema";
import { expiredSessionCookie, getCurrentSession, publicUser, requireUser, verifyPassword } from "@/lib/server/auth";
import { deleteAccount } from "@/lib/server/account-deletion";
import { parseNickname } from "@/lib/server/auth-service";
import { assertSameOrigin, errorResponse, HttpError, readJson } from "@/lib/server/http";
import { consumeAccountDeletionAttempt } from "@/lib/server/signup-throttle";

const deletionSchema = z.object({
  confirmation: z.literal("회원탈퇴"),
  password: z.string().min(1).max(128).optional(),
}).strict();

// MY-01..02
export async function GET() {
  try {
    return Response.json({ user: publicUser(await requireUser()) });
  } catch (error) {
    return errorResponse(error);
  }
}

export async function PATCH(request: Request) {
  try {
    assertSameOrigin(request);
    const user = await requireUser();
    const nickname = parseNickname(await readJson(request));
    const [updated] = await getDb().update(users).set({ nickname }).where(eq(users.id, user.id)).returning();
    return Response.json({ user: publicUser(updated) });
  } catch (error) {
    return errorResponse(error);
  }
}

export async function DELETE(request: Request) {
  try {
    assertSameOrigin(request);
    const session = await getCurrentSession();
    if (!session) throw new HttpError(401, "로그인이 필요합니다.");
    const user = session.user;
    if (user.isAdmin) throw new HttpError(403, "관리자 계정은 직접 탈퇴할 수 없습니다.");
    const parsed = deletionSchema.safeParse(await readJson(request));
    if (!parsed.success) throw new HttpError(400, "탈퇴 확인 문구와 비밀번호를 확인해주세요.");

    if (user.verificationMethod === "google" || user.verificationMethod === "kakao") {
      if (Date.now() - session.createdAt > 10 * 60 * 1000) {
        throw new HttpError(403, "간편가입 계정은 다시 로그인한 뒤 10분 이내에 탈퇴해주세요.");
      }
    } else {
      await consumeAccountDeletionAttempt(request, user.id);
      if (!parsed.data.password || !(await verifyPassword(parsed.data.password, user.passwordHash))) {
        throw new HttpError(401, "현재 비밀번호를 확인해주세요.");
      }
    }

    await deleteAccount(user);
    const response = Response.json({ ok: true }, { headers: { "Cache-Control": "no-store" } });
    response.headers.append("Set-Cookie", expiredSessionCookie(request));
    return response;
  } catch (error) {
    return errorResponse(error);
  }
}
