import { after } from "next/server";
import { recordFillsFor } from "@/server/fills";
import { handleJson } from "@/server/http";
import { sendRequest, sendSigned } from "@/server/wallet";

export function POST(request: Request) {
  const client = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ?? "local";
  return handleJson(request, sendRequest, async (input) => {
    const result = await sendSigned(input, client);
    // Costs for the portfolio; the trade has already succeeded, so this never delays or fails it.
    after(() =>
      recordFillsFor(result.signature).catch((error) =>
        console.error("recording fills failed", result.signature, error),
      ),
    );
    return result;
  });
}
