import { handleJson } from "@/server/http";
import { buildTrade, tradeRequest } from "@/server/trade";

export function POST(request: Request) {
  return handleJson(request, tradeRequest, buildTrade);
}
