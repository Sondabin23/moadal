import { and, count, eq, isNull } from "drizzle-orm";
import { z } from "zod";
import { getDb } from "@/db";
import { adminActions, pushSubscriptions, recoveryCodes, sessions, users } from "@/db/schema";
import { hashPassword, type User } from "./auth";
import { HttpError } from "./http";
import { assertUncompromisedPassword } from "./password-policy";
import { consumeRecoveryAttempt } from "./signup-throttle";

export const RECOVERY_CODE_COUNT = 10;
// 32 symbols without the look-alikes I, O, 0 and 1: 12 symbols carry 60 bits.
const ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
const CODE_LENGTH = 12;
const encoder = new TextEncoder();
const GENERIC_FAILURE = "아이디 또는 복구 코드를 확인해주세요.";

function randomSymbols(length: number, alphabet: string): string {
  // 256 is a multiple of 32, so the modulo keeps every symbol equally likely.
  const bytes = crypto.getRandomValues(new Uint8Array(length));
  return Array.from(bytes, byte => alphabet[byte % alphabet.length]).join("");
}

function formatCode(raw: string): string {
  return `${raw.slice(0, 4)}-${raw.slice(4, 8)}-${raw.slice(8, 12)}`;
}

/** Accepts the code with or without dashes and spaces, in any letter case. */
export function normalizeRecoveryCode(input: string): string | null {
  const value = input.toUpperCase().replace(/[\s-]/g, "");
  if (value.length !== CODE_LENGTH) return null;
  for (const symbol of value) if (!ALPHABET.includes(symbol)) return null;
  return value;
}

async function codeDigest(userId: string, code: string): Promise<string> {
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", encoder.encode(`${userId}:${code}`)));
  return Array.from(digest, byte => byte.toString(16).padStart(2, "0")).join("");
}

function hasOwnPassword(user: User): boolean {
  return user.verificationMethod !== "google" && user.verificationMethod !== "kakao";
}

export async function getRecoveryStatus(user: User) {
  const db = getDb();
  const [[total], [remaining]] = await Promise.all([
    db.select({ value: count() }).from(recoveryCodes).where(eq(recoveryCodes.userId, user.id)),
    db.select({ value: count() }).from(recoveryCodes)
      .where(and(eq(recoveryCodes.userId, user.id), isNull(recoveryCodes.usedAt))),
  ]);
  return { available: hasOwnPassword(user), total: total?.value ?? 0, remaining: remaining?.value ?? 0 };
}

/** Replaces every earlier code. The plain codes are returned once and never stored. */
export async function regenerateRecoveryCodes(user: User): Promise<string[]> {
  if (!hasOwnPassword(user)) throw new HttpError(400, "간편가입 계정은 연결한 서비스에서 계정을 복구합니다.");
  const raw = Array.from({ length: RECOVERY_CODE_COUNT }, () => randomSymbols(CODE_LENGTH, ALPHABET));
  const now = Date.now();
  const rows = await Promise.all(raw.map(async code => ({
    id: crypto.randomUUID(), userId: user.id, codeHash: await codeDigest(user.id, code), usedAt: null, createdAt: now,
  })));
  await getDb().transaction(async (tx) => {
    await tx.delete(recoveryCodes).where(eq(recoveryCodes.userId, user.id));
    await tx.insert(recoveryCodes).values(rows);
  });
  return raw.map(formatCode);
}

const resetSchema = z.object({
  username: z.string().trim().toLowerCase().min(1).max(254),
  code: z.string().max(40),
  newPassword: z.string().min(8).max(128),
}).strict();

/**
 * Sets a new password with one unused recovery code. An unknown ID and a wrong code
 * give the same answer, and the code is spent only together with the password change.
 */
export async function resetPasswordWithRecoveryCode(request: Request, input: unknown): Promise<void> {
  const parsed = resetSchema.safeParse(input);
  if (!parsed.success) throw new HttpError(400, "아이디, 복구 코드와 8~128자의 새 비밀번호를 입력해주세요.");
  const { username, newPassword } = parsed.data;
  await consumeRecoveryAttempt(request, username);
  const code = normalizeRecoveryCode(parsed.data.code);
  if (!code) throw new HttpError(401, GENERIC_FAILURE);

  const db = getDb();
  const [account] = await db.select().from(users)
    .where(username.includes("@") ? eq(users.email, username) : eq(users.username, username)).limit(1);
  const user = account && hasOwnPassword(account) ? account : null;
  // Hash even for an unknown ID so both answers take the same work.
  const codeHash = await codeDigest(user?.id ?? crypto.randomUUID(), code);
  if (!user) throw new HttpError(401, GENERIC_FAILURE);
  const [match] = await db.select({ id: recoveryCodes.id }).from(recoveryCodes)
    .where(and(eq(recoveryCodes.userId, user.id), eq(recoveryCodes.codeHash, codeHash), isNull(recoveryCodes.usedAt)))
    .limit(1);
  if (!match) throw new HttpError(401, GENERIC_FAILURE);
  if (user.suspendedAt !== null) throw new HttpError(403, "사용할 수 없는 계정입니다.");

  // Check the new password before the code is spent, so a rejected password keeps it.
  await assertUncompromisedPassword(newPassword);
  const passwordHash = await hashPassword(newPassword);
  await db.transaction(async (tx) => {
    const spent = await tx.update(recoveryCodes).set({ usedAt: Date.now() })
      .where(and(eq(recoveryCodes.id, match.id), isNull(recoveryCodes.usedAt)))
      .returning({ id: recoveryCodes.id });
    if (!spent.length) throw new HttpError(401, GENERIC_FAILURE);
    await tx.update(users).set({ passwordHash, passwordChangeRequired: false }).where(eq(users.id, user.id));
    await tx.delete(sessions).where(eq(sessions.userId, user.id));
    await tx.delete(pushSubscriptions).where(eq(pushSubscriptions.userId, user.id));
  });
}

/** Last resort for a member with neither password nor codes; the admin confirms identity outside the app. */
export async function issueTemporaryPassword(actor: User, userId: string): Promise<string> {
  if (!userId || userId.length > 80) throw new HttpError(404, "사용자를 찾을 수 없습니다.");
  const db = getDb();
  const [target] = await db.select().from(users).where(eq(users.id, userId)).limit(1);
  if (!target) throw new HttpError(404, "사용자를 찾을 수 없습니다.");
  if (target.isAdmin || target.id === actor.id) throw new HttpError(403, "관리자 계정에는 임시 비밀번호를 발급할 수 없습니다.");
  if (!hasOwnPassword(target)) throw new HttpError(400, "간편가입 계정은 비밀번호가 없습니다.");
  if (target.passwordHash.startsWith("!pending:")) throw new HttpError(400, "가입을 완료하지 않은 계정입니다.");
  // Mixed letters, digits and a symbol; 16 symbols from 56 carry about 93 bits.
  const temporary = `${randomSymbols(8, "abcdefghjkmnpqrstuvwxyz")}-${randomSymbols(8, ALPHABET)}`;
  const passwordHash = await hashPassword(temporary);
  await db.transaction(async (tx) => {
    await tx.update(users).set({ passwordHash, passwordChangeRequired: true }).where(eq(users.id, target.id));
    await tx.delete(sessions).where(eq(sessions.userId, target.id));
    await tx.delete(pushSubscriptions).where(eq(pushSubscriptions.userId, target.id));
    await tx.insert(adminActions).values({ id: crypto.randomUUID(), actorId: actor.id,
      action: "임시 비밀번호 발급", target: target.username ?? target.nickname, createdAt: Date.now() });
  });
  return temporary;
}
