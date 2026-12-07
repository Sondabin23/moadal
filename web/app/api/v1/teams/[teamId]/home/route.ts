import { errorResponse } from "@/lib/server/http";
import { getTeamHome } from "@/lib/server/home";

type Context = { params: Promise<{ teamId: string }> };

export async function GET(_request: Request, { params }: Context) {
  try {
    return Response.json(await getTeamHome((await params).teamId));
  } catch (error) {
    return errorResponse(error);
  }
}
