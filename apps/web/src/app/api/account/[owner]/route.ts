import { errorResponse } from "@/server/http";
import { getUsdcBalance, isWalletAddress } from "@/server/wallet";

export async function GET(_request: Request, { params }: RouteContext<"/api/account/[owner]">) {
  const { owner } = await params;
  if (!isWalletAddress(owner)) return errorResponse("invalid", "Not a wallet address.", 400);
  try {
    return Response.json(
      { owner, usdc: await getUsdcBalance(owner) },
      { headers: { "cache-control": "no-store" } },
    );
  } catch (error) {
    console.error(error);
    return errorResponse("unavailable", "Balance is unavailable right now.", 503);
  }
}
