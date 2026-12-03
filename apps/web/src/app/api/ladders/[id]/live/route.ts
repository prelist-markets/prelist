import { errorResponse } from "@/server/http";
import { getLadderView, getLiveState } from "@/server/ladders";

export async function GET(_request: Request, { params }: RouteContext<"/api/ladders/[id]/live">) {
  const { id } = await params;
  try {
    const ladder = await getLadderView(id);
    if (!ladder) return errorResponse("not_found", "This ladder doesn't exist.", 404);
    const live = await getLiveState(ladder);
    return Response.json(
      { status: ladder.status, settlementValue: ladder.settlementValue, live },
      { headers: { "cache-control": "no-store" } },
    );
  } catch (error) {
    console.error(error);
    return errorResponse("unavailable", "Live prices are unavailable right now.", 503);
  }
}
