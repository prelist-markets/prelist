import "server-only";
import type { z } from "zod";
import type { ApiError } from "@/lib/ladder";
import { TradeError } from "./trade";

export function errorResponse(code: string, message: string, status: number): Response {
  const body: ApiError = { error: { code, message } };
  return Response.json(body, { status, headers: { "cache-control": "no-store" } });
}

/** Parses a JSON body with a schema and maps known failures to clean JSON errors. */
export async function handleJson<Schema extends z.ZodType, Result>(
  request: Request,
  schema: Schema,
  run: (input: z.infer<Schema>) => Promise<Result>,
): Promise<Response> {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return errorResponse("invalid", "Send a JSON body.", 400);
  }
  const parsed = schema.safeParse(body);
  if (!parsed.success) {
    return errorResponse("invalid", parsed.error.issues[0]?.message ?? "Invalid request.", 400);
  }
  try {
    return Response.json(await run(parsed.data), { headers: { "cache-control": "no-store" } });
  } catch (error) {
    if (error instanceof TradeError) return errorResponse(error.code, error.message, error.status);
    console.error(error);
    return errorResponse("unavailable", "Something went wrong. Try again shortly.", 500);
  }
}
