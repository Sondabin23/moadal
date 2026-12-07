import { z } from "zod";
import { HttpError } from "./http";

const settings = process.env;
const encoder = new TextEncoder();

export function isSmsConfigured(): boolean {
  return Boolean(settings.SOLAPI_API_KEY?.trim() && settings.SOLAPI_API_SECRET?.trim() &&
    settings.MOADAL_SMS_FROM?.trim() && (settings.MOADAL_SMS_PEPPER?.trim().length ?? 0) >= 32);
}

export function isPassConfigured(): boolean {
  return Boolean(settings.PORTONE_STORE_ID?.trim() && settings.PORTONE_CHANNEL_KEY?.trim() &&
    settings.PORTONE_API_SECRET?.trim());
}

export function assertSmsConfigured(): void {
  if (!isSmsConfigured()) throw new HttpError(503, "문자 인증 서비스 준비 중입니다. 잠시 후 다시 시도해주세요.");
}

export function assertPassConfigured(): void {
  if (!isPassConfigured()) throw new HttpError(503, "PASS 인증 서비스 준비 중입니다. 잠시 후 다시 시도해주세요.");
}

export async function smsCodeHash(userId: string, code: string): Promise<string> {
  assertSmsConfigured();
  const key = await crypto.subtle.importKey("raw", encoder.encode(settings.MOADAL_SMS_PEPPER!.trim()),
    { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const bytes = new Uint8Array(await crypto.subtle.sign("HMAC", key, encoder.encode(`${userId}:${code}`)));
  return Array.from(bytes, byte => byte.toString(16).padStart(2, "0")).join("");
}

async function solapiAuthorization(): Promise<string> {
  const date = new Date().toISOString();
  const salt = crypto.randomUUID().replace(/-/g, "");
  const key = await crypto.subtle.importKey("raw", encoder.encode(settings.SOLAPI_API_SECRET!.trim()),
    { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const bytes = new Uint8Array(await crypto.subtle.sign("HMAC", key, encoder.encode(date + salt)));
  const signature = Array.from(bytes, byte => byte.toString(16).padStart(2, "0")).join("");
  return `HMAC-SHA256 apiKey=${settings.SOLAPI_API_KEY!.trim()}, date=${date}, salt=${salt}, signature=${signature}`;
}

/** SOLAPI's 200 response can still contain a failed registration. */
export async function sendSmsCode(phone: string, code: string): Promise<void> {
  assertSmsConfigured();
  let response: Response;
  try {
    response = await fetch("https://api.solapi.com/messages/v4/send-many/detail", {
      method: "POST",
      headers: { Authorization: await solapiAuthorization(), "Content-Type": "application/json" },
      body: JSON.stringify({ messages: [{ to: phone, from: settings.MOADAL_SMS_FROM!.trim(),
        text: `[모아달] 인증번호 ${code} (5분 유효)`, type: "SMS" }] }),
      signal: AbortSignal.timeout(10_000),
    });
    if (!response.ok) throw new Error(`SOLAPI HTTP ${response.status}`);
    const result = await response.json() as {
      failedMessageList?: unknown[];
      groupInfo?: { count?: { registeredSuccess?: number } };
    };
    if ((result.failedMessageList?.length ?? 0) > 0 || result.groupInfo?.count?.registeredSuccess !== 1) {
      throw new Error("SOLAPI did not register one message");
    }
  } catch (error) {
    console.error("SMS delivery failed", error instanceof Error ? error.name : "unknown error");
    throw new HttpError(503, "인증 문자를 보내지 못했습니다. 잠시 후 다시 시도해주세요.");
  }
}

export function passClientConfig() {
  assertPassConfigured();
  return { storeId: settings.PORTONE_STORE_ID!.trim(), channelKey: settings.PORTONE_CHANNEL_KEY!.trim() };
}

const portOneVerification = z.object({
  id: z.string(),
  status: z.string(),
  channel: z.object({ key: z.string(), type: z.enum(["LIVE", "TEST"]) }),
  verifiedCustomer: z.object({ name: z.string().min(1), phoneNumber: z.string().min(1) }).optional(),
});

/** The browser callback is never accepted as proof; PortOne's server API is authoritative. */
export async function assertPassVerified(identityVerificationId: string): Promise<void> {
  assertPassConfigured();
  let response: Response;
  try {
    response = await fetch(`https://api.portone.io/identity-verifications/${encodeURIComponent(identityVerificationId)}`, {
      headers: { Authorization: `PortOne ${settings.PORTONE_API_SECRET!.trim()}` },
      signal: AbortSignal.timeout(10_000),
    });
  } catch (error) {
    console.error("PASS result lookup failed", error instanceof Error ? error.name : "unknown error");
    throw new HttpError(503, "PASS 인증 결과를 확인하지 못했습니다. 잠시 후 다시 시도해주세요.");
  }
  if (!response.ok) throw new HttpError(503, "PASS 인증 결과를 확인하지 못했습니다. 잠시 후 다시 시도해주세요.");
  const result = portOneVerification.safeParse(await response.json());
  if (!result.success || result.data.id !== identityVerificationId || result.data.status !== "VERIFIED" ||
    result.data.channel.key !== settings.PORTONE_CHANNEL_KEY!.trim() || result.data.channel.type !== "LIVE" ||
    !result.data.verifiedCustomer) {
    throw new HttpError(400, "PASS 본인확인이 완료되지 않았습니다.");
  }
}
