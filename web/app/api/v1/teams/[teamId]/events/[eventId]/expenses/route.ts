import { addExpense, getExpenses } from "@/lib/server/event-board";
import { assertSameOrigin, errorResponse, readJson } from "@/lib/server/http";

type Context = { params: Promise<{ teamId: string; eventId: string }> };

// EVT-COST: shared costs and the computed settlement (who sends how much to whom).
export async function GET(_request: Request, context: Context): Promise<Response> {
  try {
    const { teamId, eventId } = await context.params;
    return Response.json(await getExpenses(teamId, eventId));
  } catch (error) {
    return errorResponse(error);
  }
}

export async function POST(request: Request, context: Context): Promise<Response> {
  try {
    assertSameOrigin(request);
    const { teamId, eventId } = await context.params;
    return Response.json(await addExpense(teamId, eventId, await readJson(request)), { status: 201 });
  } catch (error) {
    return errorResponse(error);
  }
}
