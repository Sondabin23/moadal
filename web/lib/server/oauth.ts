import { and, eq, lt, sql } from "drizzle-orm";
import { getDb } from "@/db";
import { oauthAccounts, oauthFlows, signupAttempts, users } from "@/db/schema";
import { createSession, type User } from "./auth";
import { clientIp } from "./client-ip";
import { HttpError } from "./http";

export type OAuthProvider = "google" | "kakao";

type ProviderConfig = { clientId: string; clientSecret: string; redirectUri: string };

const settings = process.env;
const encoder = new TextEncoder();
const FLOW_LIFETIME_MS = 10 * 60 * 1000;
const START_WINDOW_MS = 60 * 60 * 1000;

function encodeBase64Url(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function decodeBase64Url(value: string): Uint8Array {
  if (!/^[A-Za-z0-9_-]+$/.test(value)) throw new Error("Invalid base64url");
  const padded = value.replace(/-/g, "+").replace(/_/g, "/").padEnd(Math.ceil(value.length / 4) * 4, "=");
  return Uint8Array.from(atob(padded), char => char.charCodeAt(0));
}

async function sha256(value: string): Promise<string> {
  return encodeBase64Url(new Uint8Array(await crypto.subtle.digest("SHA-256", encoder.encode(value))));
}

function randomToken(): string {
  return encodeBase64Url(crypto.getRandomValues(new Uint8Array(32)));
}

function configFor(provider: OAuthProvider, request: Request): ProviderConfig | null {
  // Provider keys alone do not make social login public during rollout.
  if (settings.MOADAL_ENABLE_SOCIAL_LOGIN !== "true") return null;
  const clientId = (provider === "google" ? settings.GOOGLE_OAUTH_CLIENT_ID : settings.KAKAO_REST_API_KEY)?.trim();
  const clientSecret = (provider === "google" ? settings.GOOGLE_OAUTH_CLIENT_SECRET : settings.KAKAO_CLIENT_SECRET)?.trim();
  const configuredUri = (provider === "google" ? settings.GOOGLE_OAUTH_REDIRECT_URI : settings.KAKAO_OAUTH_REDIRECT_URI)?.trim();
  if (!clientId || !clientSecret || !configuredUri) return null;
  try {
    const callback = new URL(configuredUri);
    const requestUrl = new URL(request.url);
    const local = callback.hostname === "localhost" || callback.hostname === "127.0.0.1";
    if ((callback.protocol !== "https:" && !(local && callback.protocol === "http:")) ||
      callback.origin !== requestUrl.origin ||
      callback.pathname !== `/api/v1/auth/oauth/${provider}/callback` ||
      callback.search || callback.hash || callback.username || callback.password) return null;
    return { clientId, clientSecret, redirectUri: callback.href };
  } catch {
    return null;
  }
}

export function isOAuthConfigured(provider: OAuthProvider, request: Request): boolean {
  return configFor(provider, request) !== null;
}

function requireConfig(provider: OAuthProvider, request: Request): ProviderConfig {
  const config = configFor(provider, request);
  if (!config) throw new HttpError(503, `${provider === "google" ? "구글" : "카카오"} 간편가입 준비 중입니다.`);
  return config;
}

function flowCookieName(provider: OAuthProvider): string {
  return `moadal_oauth_${provider}`;
}

function flowCookie(provider: OAuthProvider, request: Request, value: string, maxAge: number): string {
  const secure = new URL(request.url).protocol === "https:" ? "; Secure" : "";
  return `${flowCookieName(provider)}=${value}; Path=/api/v1/auth/oauth/${provider}; Max-Age=${maxAge}; HttpOnly; SameSite=Lax${secure}`;
}

function requestCookie(request: Request, name: string): string | null {
  const raw = request.headers.get("cookie") ?? "";
  for (const part of raw.split(";")) {
    const [key, ...values] = part.trim().split("=");
    if (key === name) return values.join("=");
  }
  return null;
}

function constantTimeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let difference = 0;
  for (let index = 0; index < a.length; index++) difference |= a.charCodeAt(index) ^ b.charCodeAt(index);
  return difference === 0;
}

/** This includes returning users so an attacker cannot hammer the providers' authorization endpoints. */
async function consumeOAuthStartAttempt(request: Request): Promise<void> {
  const ip = clientIp(request);
  const key = `oauth:start:ip:${await sha256(ip)}`;
  const now = Date.now();
  const cutoff = now - START_WINDOW_MS;
  const [state] = await getDb().insert(signupAttempts).values({ key, attempts: 1, windowStart: now })
    .onConflictDoUpdate({ target: signupAttempts.key, set: {
      attempts: sql`CASE WHEN ${signupAttempts.windowStart} > ${cutoff} THEN ${signupAttempts.attempts} + 1 ELSE 1 END`,
      windowStart: sql`CASE WHEN ${signupAttempts.windowStart} > ${cutoff} THEN ${signupAttempts.windowStart} ELSE ${now} END`,
    } }).returning({ attempts: signupAttempts.attempts });
  if ((state?.attempts ?? 31) > 30) throw new HttpError(429, "간편가입 요청이 많습니다. 잠시 후 다시 시도해주세요.");
}

function redirectResponse(url: string): Response {
  return new Response(null, { status: 302, headers: {
    Location: url,
    "Cache-Control": "no-store",
    "Referrer-Policy": "no-referrer",
  } });
}

export async function startOAuth(provider: OAuthProvider, request: Request): Promise<Response> {
  const config = requireConfig(provider, request);
  await consumeOAuthStartAttempt(request);

  const state = randomToken();
  const nonce = provider === "google" ? randomToken() : null;
  const codeVerifier = provider === "google" ? randomToken() : null;
  const now = Date.now();
  await getDb().insert(oauthFlows).values({
    stateHash: await sha256(state),
    provider,
    codeVerifier,
    nonce,
    createdAt: now,
    expiresAt: now + FLOW_LIFETIME_MS,
  });
  if (Math.random() < 0.02) {
    try { await getDb().delete(oauthFlows).where(lt(oauthFlows.expiresAt, now)); }
    catch { /* Expired state cleanup is best effort. */ }
  }

  const authorization = new URL(provider === "google"
    ? "https://accounts.google.com/o/oauth2/v2/auth"
    : "https://kauth.kakao.com/oauth/authorize");
  authorization.searchParams.set("response_type", "code");
  authorization.searchParams.set("client_id", config.clientId);
  authorization.searchParams.set("redirect_uri", config.redirectUri);
  authorization.searchParams.set("state", state);
  if (provider === "google") {
    authorization.searchParams.set("scope", "openid email profile");
    authorization.searchParams.set("nonce", nonce!);
    authorization.searchParams.set("code_challenge", await sha256(codeVerifier!));
    authorization.searchParams.set("code_challenge_method", "S256");
  }

  const response = redirectResponse(authorization.href);
  response.headers.append("Set-Cookie", flowCookie(provider, request, state, FLOW_LIFETIME_MS / 1000));
  return response;
}

async function readProviderJson(response: Response): Promise<Record<string, unknown>> {
  if (!response.ok) throw new Error(`OAuth provider HTTP ${response.status}`);
  const text = await response.text();
  if (text.length > 65_536) throw new Error("OAuth provider response too large");
  const value: unknown = JSON.parse(text);
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("OAuth provider response invalid");
  return value as Record<string, unknown>;
}

async function exchangeCode(provider: OAuthProvider, code: string, config: ProviderConfig, verifier: string | null) {
  const body = new URLSearchParams({
    grant_type: "authorization_code",
    client_id: config.clientId,
    client_secret: config.clientSecret,
    redirect_uri: config.redirectUri,
    code,
  });
  if (provider === "google") {
    if (!verifier) throw new Error("Missing PKCE verifier");
    body.set("code_verifier", verifier);
  }
  const response = await fetch(provider === "google"
    ? "https://oauth2.googleapis.com/token"
    : "https://kauth.kakao.com/oauth/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded;charset=utf-8", Accept: "application/json" },
    body,
    signal: AbortSignal.timeout(10_000),
  });
  return readProviderJson(response);
}

type ProviderIdentity = { subject: string; nickname: string };

function normalizedNickname(value: unknown): string {
  if (typeof value !== "string") return "모아달 사용자";
  const result = value.trim().slice(0, 30);
  return result || "모아달 사용자";
}

async function googleIdentity(idToken: unknown, clientId: string, nonce: string | null): Promise<ProviderIdentity> {
  if (typeof idToken !== "string" || idToken.length > 16_384 || !nonce) throw new Error("Missing Google ID token");
  const segments = idToken.split(".");
  if (segments.length !== 3 || segments.some(segment => segment.length > 12_000)) throw new Error("Invalid Google ID token");
  const header: unknown = JSON.parse(new TextDecoder().decode(decodeBase64Url(segments[0])));
  const claims: unknown = JSON.parse(new TextDecoder().decode(decodeBase64Url(segments[1])));
  if (!header || typeof header !== "object" || Array.isArray(header) ||
    !claims || typeof claims !== "object" || Array.isArray(claims)) throw new Error("Invalid Google ID token");
  const jwtHeader = header as Record<string, unknown>;
  const jwtClaims = claims as Record<string, unknown>;
  if (jwtHeader.alg !== "RS256" || typeof jwtHeader.kid !== "string" || jwtHeader.kid.length > 256 ||
    (jwtClaims.iss !== "https://accounts.google.com" && jwtClaims.iss !== "accounts.google.com") ||
    jwtClaims.aud !== clientId || jwtClaims.nonce !== nonce ||
    typeof jwtClaims.sub !== "string" || !jwtClaims.sub || jwtClaims.sub.length > 255 ||
    typeof jwtClaims.exp !== "number" || jwtClaims.exp <= Date.now() / 1000 ||
    typeof jwtClaims.iat !== "number" || jwtClaims.iat > Date.now() / 1000 + 300) {
    throw new Error("Google ID token claims invalid");
  }

  const jwks = await readProviderJson(await fetch("https://www.googleapis.com/oauth2/v3/certs", {
    headers: { Accept: "application/json" }, signal: AbortSignal.timeout(10_000),
  }));
  const key = Array.isArray(jwks.keys) ? jwks.keys.find((candidate: unknown) => {
    if (!candidate || typeof candidate !== "object") return false;
    const jwk = candidate as Record<string, unknown>;
    return jwk.kid === jwtHeader.kid && jwk.kty === "RSA" && (!jwk.use || jwk.use === "sig") &&
      (!jwk.alg || jwk.alg === "RS256");
  }) : null;
  if (!key) throw new Error("Google signing key unavailable");
  const cryptoKey = await crypto.subtle.importKey("jwk", key as JsonWebKey,
    { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" }, false, ["verify"]);
  const signature = decodeBase64Url(segments[2]);
  const valid = await crypto.subtle.verify("RSASSA-PKCS1-v1_5", cryptoKey,
    signature as BufferSource, encoder.encode(`${segments[0]}.${segments[1]}`));
  if (!valid) throw new Error("Google ID token signature invalid");
  return { subject: jwtClaims.sub, nickname: normalizedNickname(jwtClaims.name) };
}

async function kakaoIdentity(accessToken: unknown): Promise<ProviderIdentity> {
  if (typeof accessToken !== "string" || !accessToken || accessToken.length > 4096) {
    throw new Error("Missing Kakao access token");
  }
  const profile = await readProviderJson(await fetch("https://kapi.kakao.com/v2/user/me", {
    headers: { Authorization: `Bearer ${accessToken}`, Accept: "application/json" },
    signal: AbortSignal.timeout(10_000),
  }));
  // Kakao's id is a Long. Reject values JS cannot represent exactly rather than merging two accounts.
  if (typeof profile.id !== "number" || !Number.isSafeInteger(profile.id) || profile.id <= 0) {
    throw new Error("Invalid Kakao service user ID");
  }
  const properties = profile.properties && typeof profile.properties === "object"
    ? profile.properties as Record<string, unknown> : {};
  const account = profile.kakao_account && typeof profile.kakao_account === "object"
    ? profile.kakao_account as Record<string, unknown> : {};
  const accountProfile = account.profile && typeof account.profile === "object"
    ? account.profile as Record<string, unknown> : {};
  return {
    subject: String(profile.id),
    nickname: normalizedNickname(properties.nickname ?? accountProfile.nickname),
  };
}

async function findOrCreateOAuthUser(provider: OAuthProvider, identity: ProviderIdentity): Promise<User> {
  const db = getDb();
  const condition = and(eq(oauthAccounts.provider, provider), eq(oauthAccounts.subject, identity.subject));
  const [existing] = await db.select({ user: users }).from(oauthAccounts)
    .innerJoin(users, eq(users.id, oauthAccounts.userId)).where(condition).limit(1);
  if (existing) {
    if (existing.user.verificationMethod !== provider) throw new Error("OAuth account method mismatch");
    return existing.user;
  }

  const userId = crypto.randomUUID();
  const now = Date.now();
  await db.transaction(async (tx) => {
    await tx.insert(users).values({
      id: userId,
      email: `${crypto.randomUUID()}@internal.moadal`,
      username: null,
      passwordHash: `!oauth:${randomToken()}`,
      nickname: identity.nickname,
      isAdmin: false,
      verificationMethod: provider,
      emailVerifiedAt: null,
      phoneVerifiedAt: null,
      identityVerifiedAt: null,
      createdAt: now,
    });
    await tx.insert(oauthAccounts).values({ provider, subject: identity.subject, userId, createdAt: now })
      .onConflictDoNothing();
  });
  const [linked] = await db.select({ user: users }).from(oauthAccounts)
    .innerJoin(users, eq(users.id, oauthAccounts.userId)).where(condition).limit(1);
  if (!linked || linked.user.verificationMethod !== provider) throw new Error("OAuth account creation failed");
  if (linked.user.id !== userId) await db.delete(users).where(eq(users.id, userId));
  return linked.user;
}

async function consumeFlow(provider: OAuthProvider, request: Request): Promise<typeof oauthFlows.$inferSelect> {
  const query = new URL(request.url).searchParams;
  const states = query.getAll("state");
  const cookieState = requestCookie(request, flowCookieName(provider));
  if (states.length !== 1 || !/^[A-Za-z0-9_-]{43}$/.test(states[0]) ||
    !cookieState || !constantTimeEqual(states[0], cookieState)) throw new Error("OAuth state mismatch");
  const [flow] = await getDb().delete(oauthFlows)
    .where(eq(oauthFlows.stateHash, await sha256(states[0]))).returning();
  if (!flow || flow.provider !== provider || flow.expiresAt <= Date.now()) throw new Error("OAuth state expired");
  return flow;
}

/** The callback never trusts provider-supplied emails or redirects. */
export async function completeOAuth(provider: OAuthProvider, request: Request): Promise<Response> {
  const destination = new URL("/", request.url);
  let sessionCookie: string | null = null;
  let outcome = "error";
  try {
    const config = requireConfig(provider, request);
    const flow = await consumeFlow(provider, request);
    const query = new URL(request.url).searchParams;
    if (query.has("error")) {
      outcome = query.get("error") === "access_denied" ? "cancelled" : "error";
    } else {
      const codes = query.getAll("code");
      if (codes.length !== 1 || !codes[0] || codes[0].length > 2048) throw new Error("OAuth code invalid");
      const tokens = await exchangeCode(provider, codes[0], config, flow.codeVerifier);
      if (provider === "kakao" && String(tokens.token_type).toLowerCase() !== "bearer") {
        throw new Error("Kakao token type invalid");
      }
      const identity = provider === "google"
        ? await googleIdentity(tokens.id_token, config.clientId, flow.nonce)
        : await kakaoIdentity(tokens.access_token);
      const user = await findOrCreateOAuthUser(provider, identity);
      sessionCookie = await createSession(user.id, request);
      outcome = "success";
    }
  } catch (error) {
    console.error(`${provider} OAuth callback failed`, error instanceof Error ? error.message : "unknown error");
  }
  destination.hash = `oauth=${outcome}`;
  const response = redirectResponse(destination.href);
  response.headers.append("Set-Cookie", flowCookie(provider, request, "", 0));
  if (sessionCookie) response.headers.append("Set-Cookie", sessionCookie);
  return response;
}
