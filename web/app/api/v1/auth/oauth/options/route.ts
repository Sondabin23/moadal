import { isOAuthConfigured } from "@/lib/server/oauth";

export async function GET(request: Request) {
  return Response.json({
    google: isOAuthConfigured("google", request),
    kakao: isOAuthConfigured("kakao", request),
  }, { headers: { "Cache-Control": "no-store" } });
}
