import { argon2id } from "@noble/hashes/argon2.js";
import { eq, gt, and } from "drizzle-orm";
import { cookies, headers } from "next/headers";
import { getDb } from "@/db";
import { sessions, users } from "@/db/schema";
import { HttpError } from "./http";

const COOKIE_NAME = "moadal_session";
const WEB_TOKEN = /^[A-Za-z0-9_-]{43}$/;
const MOBILE_AUTHORIZATION = /^Bearer (moadal_app_[A-Za-z0-9_-]{43})$/;
const SESSION_IDLE_MS = 60 * 60 * 1000;
const SESSION_ABSOLUTE_MS = 24 * 60 * 60 * 1000;
// OWASP Password Storage Cheat Sheet minimum for Argon2id (19 MiB, 2 passes, 1 lane).
const ARGON2_MEMORY_KIB = 19 * 1024;
const ARGON2_PASSES = 2;
const ARGON2_PARALLELISM = 1;
const ARGON2_HASH_BYTES = 32;
// Verify the hashes created by the original MVP so they can be upgraded on login.
const LEGACY_PBKDF2_ITERATIONS = 100_000;
const RESERVED_TEST_USERNAMES = new Set([
  "root0226", "root1234", "root5678", "moadaladmin", "test01", "test02", "test03",
]);
const encoder = new TextEncoder();

export function isReservedAdminUsername(identifier: string): boolean {
  return RESERVED_TEST_USERNAMES.has(identifier.toLowerCase());
}

export type User = typeof users.$inferSelect;
export type PublicUser = Pick<User, "id" | "email" | "username" | "nickname" | "isAdmin" | "passwordChangeRequired"> & {
  createdAt: string;
  hasPassword: boolean;
};

function encodeBase64(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function encodePasswordBase64(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/=+$/, "");
}

function decodeBase64(value: string): Uint8Array {
  const base64 = value.replace(/-/g, "+").replace(/_/g, "/");
  const binary = atob(base64.padEnd(Math.ceil(base64.length / 4) * 4, "="));
  return Uint8Array.from(binary, (char) => char.charCodeAt(0));
}

async function derivePassword(password: string, salt: Uint8Array, iterations: number): Promise<Uint8Array> {
  const material = await crypto.subtle.importKey("raw", encoder.encode(password), "PBKDF2", false, ["deriveBits"]);
  const bits = await crypto.subtle.deriveBits(
    { name: "PBKDF2", salt: salt as BufferSource, iterations, hash: "SHA-256" },
    material,
    256,
  );
  return new Uint8Array(bits);
}

function equalBytes(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a[i] ^ b[i];
  return diff === 0;
}

export async function hashPassword(password: string): Promise<string> {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const hash = argon2id(encoder.encode(password), salt, {
    m: ARGON2_MEMORY_KIB,
    t: ARGON2_PASSES,
    p: ARGON2_PARALLELISM,
    dkLen: ARGON2_HASH_BYTES,
  });
  return `$argon2id$v=19$m=${ARGON2_MEMORY_KIB},t=${ARGON2_PASSES},p=${ARGON2_PARALLELISM}$${encodePasswordBase64(salt)}$${encodePasswordBase64(hash)}`;
}

export async function verifyPassword(password: string, stored: string): Promise<boolean> {
  if (stored.startsWith("$argon2id$")) {
    const parts = stored.split("$");
    if (parts.length !== 6 || parts[0] !== "" || parts[1] !== "argon2id" || parts[2] !== "v=19" ||
      parts[3] !== `m=${ARGON2_MEMORY_KIB},t=${ARGON2_PASSES},p=${ARGON2_PARALLELISM}` ||
      !/^[A-Za-z0-9+/]{22}$/.test(parts[4]) || !/^[A-Za-z0-9+/]{43}$/.test(parts[5])) {
      return false;
    }
    try {
      const salt = decodeBase64(parts[4]);
      const expected = decodeBase64(parts[5]);
      if (salt.length !== 16 || expected.length !== ARGON2_HASH_BYTES) return false;
      const actual = argon2id(encoder.encode(password), salt, {
        m: ARGON2_MEMORY_KIB,
        t: ARGON2_PASSES,
        p: ARGON2_PARALLELISM,
        dkLen: ARGON2_HASH_BYTES,
      });
      return equalBytes(actual, expected);
    } catch {
      return false;
    }
  }

  const [algorithm, iterationsText, saltText, hashText] = stored.split(":");
  const iterations = Number(iterationsText);
  if (algorithm !== "pbkdf2-sha256" || !Number.isSafeInteger(iterations) || iterations !== LEGACY_PBKDF2_ITERATIONS) {
    return false;
  }
  try {
    const salt = decodeBase64(saltText);
    const expected = decodeBase64(hashText);
    if (salt.length !== 16 || expected.length !== 32) return false;
    return equalBytes(await derivePassword(password, salt, iterations), expected);
  } catch {
    return false;
  }
}

async function hashToken(token: string): Promise<string> {
  return encodeBase64(new Uint8Array(await crypto.subtle.digest("SHA-256", encoder.encode(token))));
}

export function publicUser(user: User): PublicUser {
  return {
    id: user.id,
    email: user.email.endsWith("@internal.moadal") ? "" : user.email,
    username: user.username,
    nickname: user.nickname,
    isAdmin: user.isAdmin,
    passwordChangeRequired: user.passwordChangeRequired,
    hasPassword: user.verificationMethod !== "google" && user.verificationMethod !== "kakao",
    createdAt: new Date(user.createdAt).toISOString(),
  };
}

function isVerificationComplete(user: User): boolean {
  if (user.isAdmin) return true;
  if (user.verificationMethod === "test" || user.verificationMethod === "password") return true;
  if (user.verificationMethod === "email") return user.emailVerifiedAt !== null;
  if (user.verificationMethod === "sms") return user.phoneVerifiedAt !== null;
  if (user.verificationMethod === "pass") return user.identityVerifiedAt !== null;
  return user.verificationMethod === "google" || user.verificationMethod === "kakao";
}

async function findPasswordAccount(identifier: string): Promise<User | null> {
  const db = getDb();
  const [user] = await db.select().from(users)
    .where(identifier.includes("@") ? eq(users.email, identifier.toLowerCase()) : eq(users.username, identifier.toLowerCase()))
    .limit(1);
  return user && user.verificationMethod !== "google" && user.verificationMethod !== "kakao"
    ? user : null;
}

export function isMobileAuthEnabled(): boolean {
  return process.env.MOADAL_ENABLE_MOBILE_AUTH === "true";
}

async function currentSessionToken(): Promise<string | undefined> {
  if (isMobileAuthEnabled()) {
    const authorization = (await headers()).get("authorization");
    if (authorization !== null) return MOBILE_AUTHORIZATION.exec(authorization)?.[1];
  }
  const token = (await cookies()).get(COOKIE_NAME)?.value;
  return token && WEB_TOKEN.test(token) ? token : undefined;
}

export async function getCurrentSession(): Promise<{ user: User; id: string; createdAt: number; expiresAt: number } | null> {
  const token = await currentSessionToken();
  if (!token) return null;
  const now = Date.now();
  const [row] = await getDb().select({ user: users, id: sessions.id, createdAt: sessions.createdAt, expiresAt: sessions.expiresAt })
    .from(sessions)
    .innerJoin(users, eq(users.id, sessions.userId))
    .where(and(
      eq(sessions.tokenHash, await hashToken(token)),
      gt(sessions.expiresAt, now),
      gt(sessions.createdAt, now - SESSION_ABSOLUTE_MS),
    ))
    .limit(1);
  return row && row.user.suspendedAt === null && isVerificationComplete(row.user)
    ? { ...row, expiresAt: Math.min(row.expiresAt, row.createdAt + SESSION_ABSOLUTE_MS) }
    : null;
}

export async function getCurrentUser(): Promise<User | null> {
  return (await getCurrentSession())?.user ?? null;
}

/** Extend an authenticated session only after a real browser input event. */
export async function refreshCurrentSessionActivity(): Promise<{ userId: string; expiresAt: number }> {
  const current = await getCurrentSession();
  if (!current) throw new HttpError(401, "로그인이 필요합니다.");
  const now = Date.now();
  const expiresAt = Math.min(now + SESSION_IDLE_MS, current.createdAt + SESSION_ABSOLUTE_MS);
  const [updated] = await getDb().update(sessions).set({ expiresAt })
    .where(and(
      eq(sessions.id, current.id),
      gt(sessions.expiresAt, now),
      gt(sessions.createdAt, now - SESSION_ABSOLUTE_MS),
    ))
    .returning({ expiresAt: sessions.expiresAt });
  if (!updated) throw new HttpError(401, "로그인이 필요합니다.");
  return { userId: current.user.id, expiresAt: updated.expiresAt };
}

export async function requireUser(): Promise<User> {
  const user = await getCurrentUser();
  if (!user) throw new HttpError(401, "로그인이 필요합니다.");
  return user;
}

export async function requireAdmin(): Promise<User> {
  const user = await requireUser();
  if (!user.isAdmin) throw new HttpError(403, "관리자 권한이 필요합니다.");
  return user;
}

async function createSessionRecord(userId: string, prefix = "") {
  const [user] = await getDb().select({ suspendedAt: users.suspendedAt }).from(users)
    .where(eq(users.id, userId)).limit(1);
  if (!user || user.suspendedAt !== null) throw new HttpError(403, "사용할 수 없는 계정입니다.");
  const token = prefix + encodeBase64(crypto.getRandomValues(new Uint8Array(32)));
  const now = Date.now();
  const expiresAt = now + SESSION_IDLE_MS;
  await getDb().insert(sessions).values({
    id: crypto.randomUUID(),
    userId,
    tokenHash: await hashToken(token),
    createdAt: now,
    expiresAt,
  });
  return { token, expiresAt };
}

export async function createMobileSession(userId: string) {
  return createSessionRecord(userId, "moadal_app_");
}

export async function createSession(userId: string, request: Request): Promise<string> {
  const { token } = await createSessionRecord(userId);
  return `${COOKIE_NAME}=${token}; Path=/; HttpOnly; SameSite=Lax${new URL(request.url).protocol === "https:" ? "; Secure" : ""}`;
}

export async function destroyCurrentSession(): Promise<void> {
  const token = await currentSessionToken();
  if (token) {
    await getDb().delete(sessions).where(eq(sessions.tokenHash, await hashToken(token)));
  }
}

export function expiredSessionCookie(request: Request): string {
  return `${COOKIE_NAME}=; Path=/; Max-Age=0; HttpOnly; SameSite=Lax${new URL(request.url).protocol === "https:" ? "; Secure" : ""}`;
}

let timingHash: Promise<string> | null = null;

/**
 * Check the password even when no account matches, against a fixed Argon2id hash,
 * so the response time does not reveal whether an identifier exists.
 */
async function passwordMatches(user: User | null, password: string): Promise<boolean> {
  if (user) return verifyPassword(password, user.passwordHash);
  timingHash ??= hashPassword(crypto.randomUUID());
  await verifyPassword(password, await timingHash);
  return false;
}

export async function findLoginUser(identifier: string, password: string): Promise<User | null> {
  const db = getDb();
  const user = await findPasswordAccount(identifier);
  if (!(await passwordMatches(user, password)) || !user) return null;
  if (user.suspendedAt !== null) throw new HttpError(403, "사용할 수 없는 계정입니다.");
  if (!isVerificationComplete(user)) throw new HttpError(403, "계정 인증을 완료해주세요.");
  if (!user.passwordHash.startsWith("$argon2id$")) {
    const passwordHash = await hashPassword(password);
    await db.update(users).set({ passwordHash })
      .where(and(eq(users.id, user.id), eq(users.passwordHash, user.passwordHash)));
    user.passwordHash = passwordHash;
  }
  return user;
}

/** Resume an incomplete signup only after the account password has been checked. */
export async function findPendingVerificationUser(identifier: string, password: string): Promise<User | null> {
  if (isReservedAdminUsername(identifier)) return null;
  const user = await findPasswordAccount(identifier);
  if (!(await passwordMatches(user, password)) || !user) return null;
  if (user.suspendedAt !== null) return null;
  return isVerificationComplete(user) ? null : user;
}
