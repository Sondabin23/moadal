import { and, eq, gt, isNull, lt, sql } from "drizzle-orm";
import { z } from "zod";
import { getDb } from "@/db";
import { passChallenges, smsChallenges, users } from "@/db/schema";
import { HttpError } from "./http";
import { assertPassConfigured, assertPassVerified, assertSmsConfigured, passClientConfig,
  sendSmsCode, smsCodeHash } from "./identity-providers";
import { consumeSignupAttempt } from "./signup-throttle";
import { requireVerificationUser } from "./verification-session";

const SMS_LIFETIME_MS = 5 * 60 * 1000;
const PASS_LIFETIME_MS = 30 * 60 * 1000;
const smsRequestSchema = z.object({ phone: z.string().transform(value => value.replace(/[\s-]/g, ""))
  .pipe(z.string().regex(/^010\d{8}$/)) });
const smsCodeSchema = z.object({ code: z.string().regex(/^\d{6}$/) });
const passCodeSchema = z.object({ identityVerificationId: z.string().regex(/^moadal-[0-9a-f-]{36}$/) });

function equalHex(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let index = 0; index < a.length; index++) diff |= a.charCodeAt(index) ^ b.charCodeAt(index);
  return diff === 0;
}

export async function requestSmsCode(request: Request, input: unknown): Promise<void> {
  assertSmsConfigured();
  const parsed = smsRequestSchema.safeParse(input);
  if (!parsed.success) throw new HttpError(400, "휴대전화 번호를 확인해주세요.");
  const user = await requireVerificationUser(request, "sms");
  await consumeSignupAttempt(request, user.username ?? user.id, "sms");
  const code = (crypto.getRandomValues(new Uint32Array(1))[0] % 1_000_000).toString().padStart(6, "0");
  const codeHash = await smsCodeHash(user.id, code);
  const now = Date.now();
  const db = getDb();
  await db.insert(smsChallenges).values({ userId: user.id, phone: parsed.data.phone, codeHash,
    attempts: 0, expiresAt: now + SMS_LIFETIME_MS, createdAt: now })
    .onConflictDoUpdate({ target: smsChallenges.userId, set: { phone: parsed.data.phone, codeHash,
      attempts: 0, expiresAt: now + SMS_LIFETIME_MS, createdAt: now } });
  try {
    await sendSmsCode(parsed.data.phone, code);
  } catch (error) {
    await db.delete(smsChallenges).where(and(eq(smsChallenges.userId, user.id), eq(smsChallenges.codeHash, codeHash)));
    throw error;
  }
}

export async function confirmSmsCode(request: Request, input: unknown): Promise<string> {
  assertSmsConfigured();
  const parsed = smsCodeSchema.safeParse(input);
  if (!parsed.success) throw new HttpError(400, "인증번호 6자리를 입력해주세요.");
  const user = await requireVerificationUser(request, "sms");
  const now = Date.now();
  const db = getDb();
  const [challenge] = await db.update(smsChallenges)
    .set({ attempts: sql`${smsChallenges.attempts} + 1` })
    .where(and(eq(smsChallenges.userId, user.id), gt(smsChallenges.expiresAt, now), lt(smsChallenges.attempts, 5)))
    .returning({ codeHash: smsChallenges.codeHash });
  if (!challenge || !equalHex(challenge.codeHash, await smsCodeHash(user.id, parsed.data.code))) {
    throw new HttpError(400, "인증번호가 맞지 않거나 만료되었습니다.");
  }
  const [consumed] = await db.delete(smsChallenges)
    .where(and(eq(smsChallenges.userId, user.id), eq(smsChallenges.codeHash, challenge.codeHash)))
    .returning({ userId: smsChallenges.userId });
  if (!consumed) throw new HttpError(400, "인증번호가 이미 사용되었습니다.");
  await db.update(users).set({ phoneVerifiedAt: now })
    .where(and(eq(users.id, user.id), isNull(users.phoneVerifiedAt)));
  return user.id;
}

export async function beginPass(request: Request) {
  assertPassConfigured();
  const user = await requireVerificationUser(request, "pass");
  await consumeSignupAttempt(request, user.username ?? user.id, "pass");
  const id = `moadal-${crypto.randomUUID()}`;
  const now = Date.now();
  const db = getDb();
  await db.transaction(async (tx) => {
    await tx.delete(passChallenges).where(eq(passChallenges.userId, user.id));
    await tx.insert(passChallenges).values({ id, userId: user.id, expiresAt: now + PASS_LIFETIME_MS, createdAt: now });
  });
  return { identityVerificationId: id, ...passClientConfig() };
}

export async function completePass(request: Request, input: unknown): Promise<string> {
  assertPassConfigured();
  const parsed = passCodeSchema.safeParse(input);
  if (!parsed.success) throw new HttpError(400, "PASS 인증 요청 정보가 올바르지 않습니다.");
  const user = await requireVerificationUser(request, "pass");
  const db = getDb();
  const [challenge] = await db.select({ id: passChallenges.id }).from(passChallenges)
    .where(and(eq(passChallenges.id, parsed.data.identityVerificationId), eq(passChallenges.userId, user.id),
      gt(passChallenges.expiresAt, Date.now()))).limit(1);
  if (!challenge) throw new HttpError(400, "PASS 인증 요청이 만료되었습니다. 다시 시도해주세요.");
  await assertPassVerified(challenge.id);
  const [consumed] = await db.delete(passChallenges)
    .where(and(eq(passChallenges.id, challenge.id), eq(passChallenges.userId, user.id), gt(passChallenges.expiresAt, Date.now())))
    .returning({ userId: passChallenges.userId });
  if (!consumed) throw new HttpError(400, "PASS 인증 요청이 이미 사용되었습니다.");
  await db.update(users).set({ identityVerifiedAt: Date.now() })
    .where(and(eq(users.id, user.id), isNull(users.identityVerifiedAt)));
  return user.id;
}
