import { createHash, timingSafeEqual } from "node:crypto";
import { runDueReminders } from "@/lib/server/notifications";

// NOTI-PUSH: Vercel Schedules (vercel.json) or an external scheduler calls this
// route to turn due reminders into notifications and send browser pushes.
// Nothing else invokes runDueReminders, so without this route no push is sent.

function digest(value: string): Buffer {
  return createHash("sha256").update(value).digest();
}

function authorized(request: Request): boolean {
  const secret = process.env.CRON_SECRET;
  if (!secret || secret.length < 16) return false;
  const header = request.headers.get("authorization") ?? "";
  // Compare fixed-length digests so the check takes the same time for any input.
  return timingSafeEqual(digest(header), digest(`Bearer ${secret}`));
}

async function handle(request: Request): Promise<Response> {
  if (!authorized(request)) {
    return Response.json({ error: "허용되지 않은 요청입니다." }, { status: 401 });
  }
  try {
    const result = await runDueReminders();
    return Response.json({ ok: true, ...result });
  } catch (error) {
    console.error("Scheduled reminder run failed", error);
    return Response.json({ ok: false }, { status: 500 });
  }
}

// Vercel path schedules send POST by default; Cron Jobs and most external pingers send GET.
export const GET = handle;
export const POST = handle;
