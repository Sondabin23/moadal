import { requireAdmin, requireUser } from "@/lib/server/auth";
import { ANNOUNCEMENT_REQUEST_MAX_BYTES, createAnnouncement, listAnnouncements } from "@/lib/server/announcements";
import { assertSameOrigin, errorResponse, readJson } from "@/lib/server/http";

export async function GET(request: Request): Promise<Response> {
  try {
    await requireUser();
    const page = new URL(request.url).searchParams.get("page");
    return Response.json(await listAnnouncements(page), { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return errorResponse(error);
  }
}

export async function POST(request: Request): Promise<Response> {
  try {
    assertSameOrigin(request);
    const actor = await requireAdmin();
    const announcement = await createAnnouncement(actor, await readJson(request, ANNOUNCEMENT_REQUEST_MAX_BYTES));
    return Response.json({ announcement }, { status: 201, headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return errorResponse(error);
  }
}
