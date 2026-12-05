import type { ApiError } from "@/lib/ladder";

/** A failed API call with the server's stable code and its message for the trader. */
export class ApiFailure extends Error {
  constructor(
    readonly code: string,
    message: string,
  ) {
    super(message);
  }
}

async function parse<T>(response: Response): Promise<T> {
  const json = (await response.json().catch(() => null)) as T | ApiError | null;
  if (!response.ok || !json) {
    const error = (json as ApiError | null)?.error;
    throw new ApiFailure(error?.code ?? "unavailable", error?.message ?? "Try again shortly.");
  }
  return json as T;
}

export async function postJson<T>(
  path: string,
  body: unknown,
  headers: Record<string, string> = {},
): Promise<T> {
  return parse<T>(
    await fetch(path, {
      method: "POST",
      headers: { "content-type": "application/json", ...headers },
      body: JSON.stringify(body),
    }),
  );
}

export async function getJson<T>(path: string): Promise<T> {
  return parse<T>(await fetch(path, { cache: "no-store" }));
}
