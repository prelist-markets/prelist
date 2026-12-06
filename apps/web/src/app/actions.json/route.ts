import { ACTION_HEADERS } from "@/server/actions";

/** Tells blink clients that ladder pages have an Action behind them (Actions spec, actions.json). */
const RULES = {
  rules: [{ pathPattern: "/l/*", apiPath: "/api/actions/ladder/*" }],
};

export function GET() {
  return Response.json(RULES, { headers: ACTION_HEADERS });
}

export function OPTIONS() {
  return new Response(null, { headers: ACTION_HEADERS });
}
