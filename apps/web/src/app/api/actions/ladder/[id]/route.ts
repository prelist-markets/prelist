import { connection } from "next/server";
import {
  ACTION_HEADERS,
  actionError,
  actionJson,
  buyFromBlink,
  ladderAction,
} from "@/server/actions";
import { TradeError } from "@/server/trade";

type Context = { params: Promise<{ id: string }> };

export async function GET(request: Request, { params }: Context) {
  await connection();
  const { id } = await params;
  const action = await ladderAction(id, new URL(request.url).origin).catch(() => null);
  return action ? actionJson(action) : actionError("This ladder doesn't exist.", 404);
}

export function OPTIONS() {
  return new Response(null, { headers: ACTION_HEADERS });
}

export async function POST(request: Request, { params }: Context) {
  const { id } = await params;
  const body = (await request.json().catch(() => null)) as {
    account?: unknown;
    data?: Record<string, unknown>;
  } | null;
  if (!body || typeof body.account !== "string") return actionError("Send the wallet account.");
  // Parameters arrive in the href's query string, or in `data` from newer clients.
  const query = Object.fromEntries(new URL(request.url).searchParams);
  try {
    return actionJson(await buyFromBlink(id, { ...query, ...body.data, account: body.account }));
  } catch (error) {
    if (error instanceof TradeError) return actionError(error.message, error.status);
    console.error("blink trade failed", error);
    return actionError("The trade couldn't be built. Try again shortly.", 500);
  }
}
