import { ACTION_HEADERS, actionJson, blinkFilled } from "@/server/actions";

type Context = { params: Promise<{ id: string }> };

export function OPTIONS() {
  return new Response(null, { headers: ACTION_HEADERS });
}

/** Action chaining callback: the client posts here once the blink's transaction confirms. */
export async function POST(request: Request, { params }: Context) {
  const { id } = await params;
  const body = await request.json().catch(() => null);
  return actionJson(await blinkFilled(id, body, new URL(request.url).origin));
}
