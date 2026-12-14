import { cronUnauthorized, isCronAuthorized } from "@/lib/server/cron-auth";
import { runDueReminders } from "@/lib/server/notifications";

// NOTI-PUSH: Vercel Schedules (vercel.json) or an external scheduler calls this
// route to turn due reminders into notifications and send browser pushes.
// Nothing else invokes runDueReminders, so without this route no push is sent.

async function handle(request: Request): Promise<Response> {
  if (!isCronAuthorized(request)) return cronUnauthorized();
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
