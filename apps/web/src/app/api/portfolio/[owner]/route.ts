import { errorResponse } from "@/server/http";
import { getPortfolio } from "@/server/portfolio";
import { isWalletAddress } from "@/server/wallet";

export async function GET(_request: Request, { params }: RouteContext<"/api/portfolio/[owner]">) {
  const { owner } = await params;
  if (!isWalletAddress(owner)) return errorResponse("invalid", "Not a wallet address.", 400);
  try {
    return Response.json(await getPortfolio(owner), { headers: { "cache-control": "no-store" } });
  } catch (error) {
    console.error(error);
    return errorResponse("unavailable", "Positions are unavailable right now.", 503);
  }
}
