import { handleJson } from "@/server/http";
import { faucetRequest, requestTestUsdc } from "@/server/wallet";

export function POST(request: Request) {
  return handleJson(request, faucetRequest, requestTestUsdc);
}
