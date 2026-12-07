import { and, eq, gt } from "drizzle-orm";
import { getDb } from "@/db";
import { users, verificationSessions } from "@/db/schema";
import { HttpError } from "./http";

const COOKIE_NAME = "moadal_verification";
const LIFETIME_MS = 30 * 60 * 1000;
const encoder = new TextEncoder();

function base64url(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

async function tokenHash(token: string): Promise<string> {
  return base64url(new Uint8Array(await crypto.subtle.digest("SHA-256", encoder.encode(token))));
}

function secureAttribute(request: Request): string {
  return new URL(request.url).protocol === "https:" ? "; Secure" : "";
}

export async function issueVerificationSession(userId: string, request: Request): Promise<string> {
  const token = base64url(crypto.getRandomValues(new Uint8Array(32)));
  const now = Date.now();
  const db = getDb();
  await db.transaction(async (tx) => {
    await tx.delete(verificationSessions).where(eq(verificationSessions.userId, userId));
    await tx.insert(verificationSessions).values({
      tokenHash: await tokenHash(token), userId, expiresAt: now + LIFETIME_MS, createdAt: now,
    });
  });
  return `${COOKIE_NAME}=${token}; Path=/; Max-Age=${LIFETIME_MS / 1000}; HttpOnly; SameSite=Lax${secureAttribute(request)}`;
}

function cookieToken(request: Request): string | null {
  const value = request.headers.get("cookie")?.split(";").map(item => item.trim())
    .find(item => item.startsWith(`${COOKIE_NAME}=`))?.slice(COOKIE_NAME.length + 1);
  return value && /^[A-Za-z0-9_-]{43}$/.test(value) ? value : null;
}

export async function getVerificationUser(request: Request) {
  const token = cookieToken(request);
  if (!token) return null;
  const [row] = await getDb().select({ user: users })
    .from(verificationSessions)
    .innerJoin(users, eq(users.id, verificationSessions.userId))
    .where(and(eq(verificationSessions.tokenHash, await tokenHash(token)), gt(verificationSessions.expiresAt, Date.now())))
    .limit(1);
  const user = row?.user;
  if (!user || user.isAdmin) return null;
  if (user.verificationMethod === "sms" && user.phoneVerifiedAt === null) return user;
  if (user.verificationMethod === "pass" && user.identityVerifiedAt === null) return user;
  return null;
}

export async function requireVerificationUser(request: Request, method: "sms" | "pass") {
  const user = await getVerificationUser(request);
  if (!user) throw new HttpError(401, "인증 세션이 만료됐습니다. 가입 인증을 다시 이어주세요.");
  if (user.verificationMethod !== method) throw new HttpError(403, "선택한 인증 방식이 아닙니다.");
  return user;
}

export async function finishVerification(userId: string, request: Request): Promise<string> {
  await getDb().delete(verificationSessions).where(eq(verificationSessions.userId, userId));
  return `${COOKIE_NAME}=; Path=/; Max-Age=0; HttpOnly; SameSite=Lax${secureAttribute(request)}`;
}
