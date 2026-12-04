import { handleJson } from "@/server/http";
import { buildClaim, claimRequest } from "@/server/portfolio";

export function POST(request: Request) {
  return handleJson(request, claimRequest, buildClaim);
}
