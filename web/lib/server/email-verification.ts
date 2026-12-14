import { and, eq, gt, isNull, lt } from "drizzle-orm";
import { z } from "zod";
import { getDb } from "@/db";
import { emailVerificationTokens, users } from "@/db/schema";
import { hashPassword } from "./auth";
import { HttpError } from "./http";
import { assertUncompromisedPassword } from "./password-policy";

const TOKEN_LIFETIME_MS = 24 * 60 * 60 * 1000;
const encoder = new TextEncoder();
const config = process.env;

export function isEmailVerificationConfigured(): boolean {
  return Boolean(config.RESEND_API_KEY?.trim() && config.MOADAL_EMAIL_FROM?.trim());
}

export function assertEmailVerificationConfigured(): void {
  if (!isEmailVerificationConfigured()) {
    throw new HttpError(503, "이메일 인증 서비스 준비 중입니다. 잠시 후 다시 시도해주세요.");
  }
}

function encodeBase64Url(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

async function hashToken(token: string): Promise<string> {
  const hash = new Uint8Array(await crypto.subtle.digest("SHA-256", encoder.encode(token)));
  return Array.from(hash, byte => byte.toString(16).padStart(2, "0")).join("");
}

/** The link secret is returned only to the sending route; the database stores its SHA-256 digest. */
export async function issueEmailVerificationToken(userId: string): Promise<string> {
  const token = encodeBase64Url(crypto.getRandomValues(new Uint8Array(32)));
  const now = Date.now();
  const db = getDb();
  await db.delete(emailVerificationTokens).where(lt(emailVerificationTokens.expiresAt, now));
  await db.insert(emailVerificationTokens).values({
    id: crypto.randomUUID(),
    userId,
    tokenHash: await hashToken(token),
    expiresAt: now + TOKEN_LIFETIME_MS,
    createdAt: now,
  });
  return token;
}

/** Sends only through a configured provider; no local/dev bypass or token echo. */
export async function sendEmailVerification(to: string, token: string, request: Request): Promise<void> {
  assertEmailVerificationConfigured();
  const link = new URL("/", request.url);
  // Fragments do not appear in HTTP requests, server logs, or Referer headers.
  link.hash = `verify-email=${token}`;
  const body = {
    from: config.MOADAL_EMAIL_FROM!.trim(),
    to: [to],
    subject: "[모아달] 이메일 주소를 확인해주세요",
    text: `모아달 회원가입을 완료하려면 아래 링크를 열고 비밀번호를 직접 설정해주세요.\n\n${link.toString()}\n\n이 링크는 24시간 동안 유효하며, 직접 가입하지 않았다면 이 메일을 무시해 주세요.`,
    html: `<p>모아달 회원가입을 완료하려면 이메일 주소를 확인하고 비밀번호를 직접 설정해 주세요.</p><p><a href="${link.toString()}">가입 완료하기</a></p><p>이 링크는 24시간 동안 유효합니다. 직접 가입하지 않았다면 이 메일을 무시해 주세요.</p>`,
  };
  let response: Response;
  try {
    response = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${config.RESEND_API_KEY!.trim()}`,
        "Content-Type": "application/json",
        "Idempotency-Key": `moadal-email-verification/${await hashToken(token)}`,
      },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(10_000),
    });
  } catch (error) {
    console.error("Email verification delivery failed", error instanceof Error ? error.name : "unknown error");
    throw new HttpError(503, "인증 메일을 보내지 못했습니다. 잠시 후 다시 시도해주세요.");
  }
  if (!response.ok) {
    console.error("Email verification delivery failed", response.status);
    throw new HttpError(503, "인증 메일을 보내지 못했습니다. 잠시 후 다시 시도해주세요.");
  }
}

const verifySchema = z.object({
  token: z.string().regex(/^[A-Za-z0-9_-]{43}$/),
  nickname: z.string().trim().min(1).max(30),
  password: z.string().min(8).max(128),
}).strict();

/** Check the link before screening the new password, then consume it atomically. */
export async function verifyEmail(input: unknown): Promise<{ email: string; method: "email" }> {
  const parsed = verifySchema.safeParse(input);
  if (!parsed.success) throw new HttpError(400, "인증 링크가 올바르지 않습니다.");
  const now = Date.now();
  const db = getDb();
  const [challenge] = await db.select({ id: emailVerificationTokens.id, userId: emailVerificationTokens.userId })
    .from(emailVerificationTokens)
    .where(and(eq(emailVerificationTokens.tokenHash, await hashToken(parsed.data.token)), gt(emailVerificationTokens.expiresAt, now)))
    .limit(1);
  if (!challenge) throw new HttpError(400, "인증 링크가 만료되었거나 이미 사용되었습니다.");

  const [user] = await db.select().from(users).where(eq(users.id, challenge.userId)).limit(1);
  if (!user || user.isAdmin || user.verificationMethod !== "email") {
    throw new HttpError(400, "인증 링크를 처리하지 못했습니다.");
  }
  if (user.emailVerifiedAt !== null) {
    throw new HttpError(400, "인증 링크가 만료되었거나 이미 사용되었습니다.");
  }
  await assertUncompromisedPassword(parsed.data.password);
  const passwordHash = await hashPassword(parsed.data.password);
  await db.transaction(async (tx) => {
    const [consumed] = await tx.delete(emailVerificationTokens)
      .where(and(eq(emailVerificationTokens.id, challenge.id), gt(emailVerificationTokens.expiresAt, Date.now())))
      .returning({ userId: emailVerificationTokens.userId });
    if (!consumed) throw new HttpError(400, "인증 링크가 만료되었거나 이미 사용되었습니다.");
    const [updated] = await tx.update(users).set({
      emailVerifiedAt: Date.now(), nickname: parsed.data.nickname, passwordHash,
    }).where(and(eq(users.id, consumed.userId), isNull(users.emailVerifiedAt)))
      .returning({ id: users.id });
    if (!updated) throw new HttpError(400, "인증 링크가 만료되었거나 이미 사용되었습니다.");
    await tx.delete(emailVerificationTokens).where(eq(emailVerificationTokens.userId, consumed.userId));
  });
  return { email: user.email, method: "email" };
}
