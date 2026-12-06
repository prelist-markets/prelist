import { handleJson } from "@/server/http";
import { quoteRangeTrade, rangeQuoteRequest } from "@/server/range";

export function POST(request: Request) {
  return handleJson(request, rangeQuoteRequest, quoteRangeTrade);
}
