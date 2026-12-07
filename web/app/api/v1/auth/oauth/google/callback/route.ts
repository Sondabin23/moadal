import { completeOAuth } from "@/lib/server/oauth";

export async function GET(request: Request) {
  return completeOAuth("google", request);
}
