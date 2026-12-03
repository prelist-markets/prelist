import { handleJson } from "@/server/http";
import { quoteRequest, quoteTrade } from "@/server/trade";

export function POST(request: Request) {
  return handleJson(request, quoteRequest, quoteTrade);
}
