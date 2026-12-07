import { and, eq, gt, inArray, lt, sql } from "drizzle-orm";
import { getDb } from "@/db";
import { loginAttempts, users } from "@/db/schema";
import { clientIp } from "./client-ip";
import { HttpError } from "./http";

const WINDOW_MS = 15 * 60 * 1000;
const PAIR_LIMIT = 5;
const ACCOUNT_LIMIT = 30;
const IP_LIMIT = 300;
const encoder = new TextEncoder();

async function opaqueKey(value: string): Promise<string> {
  const bytes = new Uint8Array(await crypto.subtle.digest("SHA-256", encoder.encode(value)));
  return Array.from(bytes, byte => byte.toString(16).padStart(2, "0")).join("");
}

export type LoginAttemptKeys = { pair: string; account: string; ip: string; accountUserId: string | null };

/** Bound guesses against one account even if the client rotates IP addresses. */
export async function loginAttemptKey(request: Request, identifier: string): Promise<LoginAttemptKeys> {
  const ip = clientIp(request);
  const account = identifier.trim().toLowerCase();
  const [pairKey, accountKey, ipKey, matchingUsers] = await Promise.all([
    opaqueKey(`login:pair:${account}|${ip}`),
    opaqueKey(`login:account:${account}`),
    opaqueKey(`login:ip:${ip}`),
    getDb().select({ id: users.id }).from(users)
      .where(account.includes("@") ? eq(users.email, account) : eq(users.username, account)).limit(1),
  ]);
  return { pair: pairKey, account: accountKey, ip: ipKey, accountUserId: matchingUsers[0]?.id ?? null };
}

async function reserveAttempt(key: string, limit: number, scope: "pair" | "account" | "ip", accountUserId: string | null): Promise<void> {
  const now = Date.now();
  const windowStart = now - WINDOW_MS;
  const [state] = await getDb().insert(loginAttempts)
    .values({ key, scope, accountUserId, failures: 1, windowStart: now, blockedUntil: 0 })
    .onConflictDoUpdate({ target: loginAttempts.key, set: {
      scope,
      accountUserId,
      failures: sql`CASE WHEN ${loginAttempts.blockedUntil} > ${now} THEN ${loginAttempts.failures} WHEN ${loginAttempts.windowStart} > ${windowStart} THEN ${loginAttempts.failures} + 1 ELSE 1 END`,
      windowStart: sql`CASE WHEN ${loginAttempts.blockedUntil} > ${now} THEN ${loginAttempts.windowStart} WHEN ${loginAttempts.windowStart} > ${windowStart} THEN ${loginAttempts.windowStart} ELSE ${now} END`,
      blockedUntil: sql`CASE WHEN ${loginAttempts.blockedUntil} > ${now} THEN ${loginAttempts.blockedUntil} WHEN ${loginAttempts.windowStart} > ${windowStart} AND ${loginAttempts.failures} + 1 > ${limit} THEN ${now + WINDOW_MS} ELSE 0 END`,
    } }).returning({ blockedUntil: loginAttempts.blockedUntil });
  if (state?.blockedUntil > now) throw new HttpError(429, "로그인 시도가 많습니다. 잠시 후 다시 시도해주세요.",
    Math.max(1, Math.ceil((state.blockedUntil - now) / 1000)));
}

async function rejectAlreadyBlocked(keys: LoginAttemptKeys): Promise<void> {
  const now = Date.now();
  const rows = await getDb().select({ blockedUntil: loginAttempts.blockedUntil }).from(loginAttempts)
    .where(and(inArray(loginAttempts.key, [keys.pair, keys.account, keys.ip]), gt(loginAttempts.blockedUntil, now)));
  const blockedUntil = Math.max(0, ...rows.map(row => row.blockedUntil));
  if (blockedUntil > now) throw new HttpError(429, "로그인 시도가 많습니다. 잠시 후 다시 시도해주세요.",
    Math.max(1, Math.ceil((blockedUntil - now) / 1000)));
}

/** Reserve counters before password verification; a blocked attempt stops before other counters grow. */
export async function consumeLoginAttempt(keys: LoginAttemptKeys): Promise<void> {
  // A blocked pair must not drive the account-wide or IP-wide counters upward.
  await rejectAlreadyBlocked(keys);
  await reserveAttempt(keys.pair, PAIR_LIMIT, "pair", keys.accountUserId);
  await reserveAttempt(keys.account, ACCOUNT_LIMIT, "account", keys.accountUserId);
  await reserveAttempt(keys.ip, IP_LIMIT, "ip", null);
  if (Math.random() < 0.02) {
    const now = Date.now();
    try {
      await getDb().delete(loginAttempts).where(and(
        lt(loginAttempts.windowStart, now - 2 * WINDOW_MS),
        lt(loginAttempts.blockedUntil, now),
      ));
    } catch (error) {
      console.error("Login throttle cleanup failed", error);
    }
  }
}

export async function clearLoginFailures(keys: LoginAttemptKeys): Promise<void> {
  // Keep the IP-wide counter: a successful login must not reset a shared client limit.
  await getDb().delete(loginAttempts).where(inArray(loginAttempts.key, [keys.pair, keys.account]));
}
