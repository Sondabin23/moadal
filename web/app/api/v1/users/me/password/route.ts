import { and, eq } from "drizzle-orm";
import { z } from "zod";
import { getDb } from "@/db";
import { pushSubscriptions, sessions, users } from "@/db/schema";
import { expiredSessionCookie, hashPassword, requireUser, verifyPassword } from "@/lib/server/auth";
import { assertSameOrigin, errorResponse, HttpError, readJson } from "@/lib/server/http";
import { consumePasswordChangeAttempt } from "@/lib/server/signup-throttle";
import { assertUncompromisedPassword } from "@/lib/server/password-policy";

const schema = z.object({
  currentPassword: z.string().min(1).max(128),
  newPassword: z.string().min(8).max(128),
}).strict();

export async function POST(request: Request) {
  try {
    assertSameOrigin(request);
    const user = await requireUser();
    if (user.verificationMethod === "google" || user.verificationMethod === "kakao") {
      throw new HttpError(400, "간편가입 계정은 모아달 비밀번호가 없습니다.");
    }
    const parsed = schema.safeParse(await readJson(request));
    if (!parsed.success) throw new HttpError(400, "비밀번호는 8~128자로 입력해주세요.");
    const { currentPassword, newPassword } = parsed.data;

    await consumePasswordChangeAttempt(request, user.id);
    if (!(await verifyPassword(currentPassword, user.passwordHash))) {
      throw new HttpError(401, "현재 비밀번호를 확인해주세요.");
    }
    if (currentPassword === newPassword) {
      throw new HttpError(400, "새 비밀번호는 현재 비밀번호와 다르게 입력해주세요.");
    }
    await assertUncompromisedPassword(newPassword);

    const passwordHash = await hashPassword(newPassword);
    const db = getDb();
    await db.transaction(async (tx) => {
      const updated = await tx.update(users).set({ passwordHash, passwordChangeRequired: false })
        .where(and(eq(users.id, user.id), eq(users.passwordHash, user.passwordHash)))
        .returning({ id: users.id });
      if (!updated.length) throw new HttpError(409, "계정 정보가 변경됐습니다. 다시 로그인해주세요.");
      await tx.delete(sessions).where(eq(sessions.userId, user.id));
      await tx.delete(pushSubscriptions).where(eq(pushSubscriptions.userId, user.id));
    });

    const response = Response.json({ ok: true }, { headers: { "Cache-Control": "no-store" } });
    response.headers.append("Set-Cookie", expiredSessionCookie(request));
    return response;
  } catch (error) {
    return errorResponse(error);
  }
}
