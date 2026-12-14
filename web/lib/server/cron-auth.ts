import { createHash, timingSafeEqual } from "node:crypto";

function digest(value: string): Buffer {
  return createHash("sha256").update(value).digest();
}

/** Scheduled routes accept only `Authorization: Bearer <CRON_SECRET>`. */
export function isCronAuthorized(request: Request): boolean {
  const secret = process.env.CRON_SECRET;
  if (!secret || secret.length < 16) return false;
  const header = request.headers.get("authorization") ?? "";
  // Compare fixed-length digests so the check takes the same time for any input.
  return timingSafeEqual(digest(header), digest(`Bearer ${secret}`));
}

export function cronUnauthorized(): Response {
  return Response.json({ error: "허용되지 않은 요청입니다." }, { status: 401 });
}
