import { handleJson } from "@/server/http";
import { sendRequest, sendSigned } from "@/server/wallet";

export function POST(request: Request) {
  const client = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ?? "local";
  return handleJson(request, sendRequest, (input) => sendSigned(input, client));
}
