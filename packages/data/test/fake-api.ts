import { readFileSync } from "node:fs";
import { DataClient } from "../src/client";

export function fixture(name: string): unknown {
  return JSON.parse(readFileSync(new URL(`./fixtures/${name}.json`, import.meta.url), "utf8"));
}

type Handler = (url: URL) => { status: number; body: unknown } | unknown;

export interface FakeApi {
  client: DataClient;
  calls: URL[];
}

/**
 * A DataClient whose HTTP goes to `routes`, matched on the URL path in order.
 * Return `{ status, body }` for errors; anything else is a 200 JSON body.
 */
export function fakeApi(routes: [RegExp, Handler][], nowMs: number): FakeApi {
  const calls: URL[] = [];
  const fetch = async (input: string | URL | Request): Promise<Response> => {
    const url = new URL(input instanceof Request ? input.url : String(input));
    calls.push(url);
    for (const [pattern, handler] of routes) {
      if (!pattern.test(url.pathname)) continue;
      const result = handler(url);
      const isError =
        typeof result === "object" && result !== null && "status" in result && "body" in result;
      const status = isError ? (result as { status: number }).status : 200;
      const body = isError ? (result as { body: unknown }).body : result;
      return new Response(JSON.stringify(body), {
        status,
        headers: { "content-type": "application/json" },
      });
    }
    return new Response(JSON.stringify({ error: "no route" }), { status: 404 });
  };
  const client = new DataClient({ proApiKey: "test", maxRetries: 0, fetch, now: () => nowMs });
  return { client, calls };
}

/** An OHLCV response body from `[time, close]` pairs, newest first like the API. */
export function ohlcvBody(rows: [number, number][]): unknown {
  const list = [...rows].sort((a, b) => b[0] - a[0]).map(([t, c]) => [t, c, c, c, c, 100]);
  return {
    data: { id: "x", type: "ohlcv_request_response", attributes: { ohlcv_list: list } },
    meta: {},
  };
}
