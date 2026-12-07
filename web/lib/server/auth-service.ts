import { eq } from "drizzle-orm";
import { z } from "zod";
import { getDb } from "@/db";
import { users } from "@/db/schema";
import { findLoginUser, hashPassword, isReservedAdminUsername } from "./auth";
import { HttpError, readJson } from "./http";
import { clearLoginFailures, consumeLoginAttempt, loginAttemptKey } from "./login-throttle";
import { assertUncompromisedPassword } from "./password-policy";

const passwordSignupBase = {
  password: z.string().min(8).max(128),
  nickname: z.string().trim().min(1).max(30),
};

const signupSchema = z.discriminatedUnion("verificationMethod", [
  z.object({ verificationMethod: z.literal("password"),
    username: z.string().trim().toLowerCase().regex(/^[a-z][a-z0-9._-]{2,29}$/),
    password: passwordSignupBase.password,
    confirmPassword: z.string().max(128) }),
  z.object({ verificationMethod: z.literal("email"),
    email: z.string().trim().toLowerCase().email().max(254) }),
  z.object({ ...passwordSignupBase, verificationMethod: z.literal("sms"),
    username: z.string().trim().toLowerCase().regex(/^[a-z][a-z0-9._-]{2,29}$/) }),
  z.object({ ...passwordSignupBase, verificationMethod: z.literal("pass"),
    username: z.string().trim().toLowerCase().regex(/^[a-z][a-z0-9._-]{2,29}$/) }),
]);

export function parseSignup(input: unknown): z.infer<typeof signupSchema> {
  const parsed = signupSchema.safeParse(input);
  if (!parsed.success) throw new HttpError(400, "가입 정보와 인증 방식을 확인해주세요. 아이디는 영문으로 시작하는 3~30자여야 합니다.");
  if (parsed.data.verificationMethod === "password" && parsed.data.password !== parsed.data.confirmPassword) {
    throw new HttpError(400, "비밀번호가 서로 다릅니다.");
  }
  if (parsed.data.verificationMethod === "email" && parsed.data.email.endsWith("@internal.moadal")) {
    throw new HttpError(400, "사용할 수 없는 이메일 주소입니다.");
  }
  if (parsed.data.verificationMethod !== "email" && isReservedAdminUsername(parsed.data.username)) {
    throw new HttpError(400, "사용할 수 없는 아이디입니다.");
  }
  return parsed.data;
}

const loginSchema = z.object({
  email: z.string().trim().min(1).max(254).optional(),
  identifier: z.string().trim().min(1).max(254).optional(),
  username: z.string().trim().min(1).max(254).optional(),
  password: z.string().min(1).max(128),
});

export function parseLogin(input: unknown): { identifier: string; password: string } {
  const parsed = loginSchema.safeParse(input);
  if (!parsed.success) throw new HttpError(400, "아이디와 비밀번호를 입력해주세요.");
  const identifier = parsed.data.identifier ?? parsed.data.email ?? parsed.data.username;
  if (!identifier) throw new HttpError(400, "아이디와 비밀번호를 입력해주세요.");
  return { identifier, password: parsed.data.password };
}

export async function authenticatePassword(request: Request) {
  const { identifier, password } = parseLogin(await readJson(request));
  const throttleKey = await loginAttemptKey(request, identifier);
  await consumeLoginAttempt(throttleKey);
  const user = await findLoginUser(identifier, password);
  if (!user) throw new HttpError(401, "아이디 또는 비밀번호를 확인해주세요.");
  await clearLoginFailures(throttleKey);
  return user;
}

export async function createUser(input: z.infer<typeof signupSchema>) {
  if (input.verificationMethod !== "email") await assertUncompromisedPassword(input.password);
  const db = getDb();
  const emailSignup = input.verificationMethod === "email";
  // Email ownership is proved before the user chooses a usable password.
  // A pending address can therefore be claimed by its actual mailbox owner.
  const [user] = await db.insert(users).values({
    id: crypto.randomUUID(),
    email: emailSignup ? input.email : `${crypto.randomUUID()}@internal.moadal`,
    username: emailSignup ? null : input.username,
    passwordHash: emailSignup ? `!pending:${crypto.randomUUID()}` : await hashPassword(input.password),
    nickname: emailSignup ? "가입 대기 중" : input.verificationMethod === "password" ? input.username : input.nickname,
    isAdmin: false,
    verificationMethod: input.verificationMethod,
    emailVerifiedAt: null,
    phoneVerifiedAt: null,
    identityVerifiedAt: null,
    createdAt: Date.now(),
  }).onConflictDoNothing().returning();
  if (user) return user;
  if (!emailSignup) throw new HttpError(409, "이미 사용 중인 아이디입니다.");

  const [existing] = await db.select().from(users).where(eq(users.email, input.email)).limit(1);
  if (existing?.verificationMethod === "email" && existing.emailVerifiedAt === null) return existing;
  // Give the same public response for a verified and an unknown address.
  return null;
}

const nicknameSchema = z.object({ nickname: z.string().trim().min(1).max(30) });

export function parseNickname(input: unknown): string {
  const parsed = nicknameSchema.safeParse(input);
  if (!parsed.success) throw new HttpError(400, "닉네임은 1~30자로 입력해주세요.");
  return parsed.data.nickname;
}
