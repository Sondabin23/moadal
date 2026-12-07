import { HttpError } from "./http";

const COMMON_PASSWORDS = new Set([
  "qwer123$", "password", "password1", "password123", "12345678",
  "123456789", "1234567890", "qwerty123", "qwer1234", "admin1234",
]);
const encoder = new TextEncoder();

/** Check only a five-character SHA-1 prefix against the HIBP breach corpus. */
export async function assertUncompromisedPassword(password: string): Promise<void> {
  if (COMMON_PASSWORDS.has(password.toLowerCase())) {
    throw new HttpError(400, "이미 널리 알려진 비밀번호입니다. 다른 비밀번호를 사용해주세요.");
  }

  const digest = new Uint8Array(await crypto.subtle.digest("SHA-1", encoder.encode(password)));
  const fullHash = Array.from(digest, byte => byte.toString(16).padStart(2, "0")).join("").toUpperCase();
  const prefix = fullHash.slice(0, 5);
  const suffix = fullHash.slice(5);
  let response: Response;
  try {
    response = await fetch(`https://api.pwnedpasswords.com/range/${prefix}`, {
      headers: { "User-Agent": "MOADAL-Password-Screening/1.0", "Add-Padding": "true" },
      signal: AbortSignal.timeout(5_000),
    });
  } catch {
    throw new HttpError(503, "비밀번호 안전성을 확인하지 못했습니다. 잠시 후 다시 시도해주세요.");
  }
  if (!response.ok) {
    throw new HttpError(503, "비밀번호 안전성을 확인하지 못했습니다. 잠시 후 다시 시도해주세요.");
  }
  const body = await response.text();
  if (body.length > 100_000) {
    throw new HttpError(503, "비밀번호 안전성을 확인하지 못했습니다. 잠시 후 다시 시도해주세요.");
  }
  for (const line of body.split(/\r?\n/)) {
    const [candidate, countText] = line.split(":", 2);
    if (candidate === suffix && Number(countText) > 0) {
      throw new HttpError(400, "유출된 기록이 있는 비밀번호입니다. 다른 비밀번호를 사용해주세요.");
    }
  }
}
