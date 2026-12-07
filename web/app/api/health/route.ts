import { getDb } from "@/db";
import { users } from "@/db/schema";
import { verifyImageStorageConfiguration } from "@/lib/server/storage";

export const dynamic = "force-dynamic";

export async function GET(): Promise<Response> {
  try {
    await getDb().select({ id: users.id }).from(users).limit(1);
    await verifyImageStorageConfiguration();
    return Response.json({ status: "ok" }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    console.error("Service health check failed", error instanceof Error ? error.name : "unknown");
    return Response.json({ status: "unavailable" }, {
      status: 503,
      headers: { "Cache-Control": "no-store" },
    });
  }
}
