import { lt, sql } from "drizzle-orm";
import { getDb } from "@/db";
import { signupAttempts } from "@/db/schema";
import { clientIp } from "./client-ip";
import { HttpError } from "./http";

const WINDOW_MS = 60 * 60 * 1000;
const encoder = new TextEncoder();

async function opaqueKey(value: string): Promise<string> {
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", encoder.encode(value)));
  return Array.from(digest, byte => byte.toString(16).padStart(2, "0")).join("");
}

/** Atomic Postgres counter: parallel requests cannot each slip through the limit. */
async function consume(key: string, maximum: number): Promise<void> {
  const now = Date.now();
  const cutoff = now - WINDOW_MS;
  const [state] = await getDb().insert(signupAttempts)
    .values({ key, attempts: 1, windowStart: now })
    .onConflictDoUpdate({ target: signupAttempts.key, set: {
      attempts: sql`CASE WHEN ${signupAttempts.windowStart} > ${cutoff} THEN ${signupAttempts.attempts} + 1 ELSE 1 END`,
      windowStart: sql`CASE WHEN ${signupAttempts.windowStart} > ${cutoff} THEN ${signupAttempts.windowStart} ELSE ${now} END`,
    } })
    .returning({ attempts: signupAttempts.attempts });
  if ((state?.attempts ?? maximum + 1) > maximum) {
    throw new HttpError(429, "요청이 많습니다. 한 시간 후 다시 시도해주세요.");
  }
}

/** Separate IP and account caps defend provider calls and password hashing work. */
export async function consumeSignupAttempt(request: Request, accountIdentifier: string, purpose: "signup" | "resend" | "sms" | "pass"): Promise<void> {
  const ip = clientIp(request);
  await consume(await opaqueKey(`${purpose}:ip:${ip}`), purpose === "signup" ? 10 : purpose === "resend" ? 20 : 5);
  await consume(await opaqueKey(`${purpose}:account:${accountIdentifier.toLowerCase()}`), 3);

  // Opportunistic cleanup bounds storage without a scheduled job.
  if (Math.random() < 0.02) {
    try {
      await getDb().delete(signupAttempts).where(lt(signupAttempts.windowStart, Date.now() - 2 * WINDOW_MS));
    } catch (error) {
      console.error("Signup throttle cleanup failed", error);
    }
  }
}

/** Limit authenticated current-password guesses by both client IP and stable account ID. */
export async function consumePasswordChangeAttempt(request: Request, userId: string): Promise<void> {
  const ip = clientIp(request);
  await consume(await opaqueKey(`password-change:ip:${ip}`), 20);
  await consume(await opaqueKey(`password-change:account:${userId}`), 5);
}

/** Bound password guesses in the account deletion flow independently of password changes. */
export async function consumeAccountDeletionAttempt(request: Request, userId: string): Promise<void> {
  const ip = clientIp(request);
  await consume(await opaqueKey(`account-deletion:ip:${ip}`), 20);
  await consume(await opaqueKey(`account-deletion:account:${userId}`), 5);
}

/** Recovery codes carry 60 bits, but guesses are still capped per IP and per account ID. */
export async function consumeRecoveryAttempt(request: Request, accountIdentifier: string): Promise<void> {
  const ip = clientIp(request);
  await consume(await opaqueKey(`recovery:ip:${ip}`), 20);
  await consume(await opaqueKey(`recovery:account:${accountIdentifier.toLowerCase()}`), 5);
}

/** Bound authenticated invite lookups and join requests by both IP and account. */
export async function consumeTeamInviteAttempt(request: Request, userId: string): Promise<void> {
  const ip = clientIp(request);
  await consume(await opaqueKey(`team-invite:ip:${ip}`), 100);
  await consume(await opaqueKey(`team-invite:account:${userId}`), 20);
}
