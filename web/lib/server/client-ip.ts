/** Vercel overwrites X-Forwarded-For with the public client IP before invoking a Function. */
export function clientIp(request: Request): string {
  return request.headers.get("x-forwarded-for")?.split(",", 1)[0]?.trim() || "local";
}
