import { deleteExpense } from "@/lib/server/event-board";
import { assertSameOrigin, errorResponse } from "@/lib/server/http";

type Context = { params: Promise<{ teamId: string; eventId: string; expenseId: string }> };

// EVT-COST: the recorder, the payer or the owner removes an expense.
export async function DELETE(request: Request, context: Context): Promise<Response> {
  try {
    assertSameOrigin(request);
    const { teamId, eventId, expenseId } = await context.params;
    return Response.json(await deleteExpense(teamId, eventId, expenseId));
  } catch (error) {
    return errorResponse(error);
  }
}
