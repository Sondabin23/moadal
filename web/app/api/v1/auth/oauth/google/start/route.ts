import { errorResponse } from "@/lib/server/http";
import { startOAuth } from "@/lib/server/oauth";

export async function GET(request: Request) {
  try { return await startOAuth("google", request); }
  catch (error) { return errorResponse(error); }
}
