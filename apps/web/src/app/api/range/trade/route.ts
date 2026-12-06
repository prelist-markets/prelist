import { handleJson } from "@/server/http";
import { buildRangeTrade, rangeTradeRequest } from "@/server/range";

export function POST(request: Request) {
  return handleJson(request, rangeTradeRequest, buildRangeTrade);
}
