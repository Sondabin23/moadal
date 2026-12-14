import { cronUnauthorized, isCronAuthorized } from "@/lib/server/cron-auth";
import { retryStorageDeletions } from "@/lib/server/storage-cleanup";

// STORAGE-CLEANUP: Vercel Schedules calls this hourly to delete photo objects whose
// rows were removed but whose Storage deletion failed or never ran.

async function handle(request: Request): Promise<Response> {
  if (!isCronAuthorized(request)) return cronUnauthorized();
  try {
    const result = await retryStorageDeletions();
    return Response.json({ ok: true, ...result });
  } catch (error) {
    console.error("Scheduled storage cleanup failed", error);
    return Response.json({ ok: false }, { status: 500 });
  }
}

export const GET = handle;
export const POST = handle;
