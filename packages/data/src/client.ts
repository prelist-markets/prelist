import Coingecko from "@coingecko/coingecko-typescript";

export interface DataClientOptions {
  /** Paid (Analyst) key. Preferred when both keys are set. */
  proApiKey?: string | null;
  /** Free demo key; lower rate limits, same onchain endpoints. */
  demoApiKey?: string | null;
  /** Retries for 429, 5xx and connection errors, handled by the SDK with backoff. */
  maxRetries?: number;
  timeoutMs?: number;
  /** Injected in tests. */
  fetch?: typeof globalThis.fetch;
  /** Wall clock in unix milliseconds; injected in tests. */
  now?: () => number;
}

/** Where a value came from, stored in settlement evidence (market rules 9). */
export interface Source {
  endpoint: string;
  params: Record<string, unknown>;
  fetchedAt: string;
}

export interface Fetched<T> {
  value: T;
  source: Source;
}

/** One reusable SDK client plus the clock used to stamp sources. */
export class DataClient {
  readonly sdk: Coingecko;
  readonly now: () => number;

  constructor(options: DataClientOptions = {}) {
    const proApiKey = options.proApiKey ?? process.env.COINGECKO_PRO_API_KEY ?? null;
    const demoApiKey = options.demoApiKey ?? process.env.COINGECKO_DEMO_API_KEY ?? null;
    if (!proApiKey && !demoApiKey) {
      throw new Error("set COINGECKO_PRO_API_KEY or COINGECKO_DEMO_API_KEY");
    }
    this.sdk = new Coingecko({
      ...(proApiKey
        ? { proAPIKey: proApiKey, environment: "pro" }
        : { demoAPIKey: demoApiKey, environment: "demo" }),
      maxRetries: options.maxRetries ?? 3,
      timeout: options.timeoutMs ?? 20_000,
      ...(options.fetch ? { fetch: options.fetch } : {}),
    });
    this.now = options.now ?? Date.now;
  }

  /** Runs a request and records its endpoint, params and fetch time. */
  async fetch<T>(
    endpoint: string,
    params: Record<string, unknown>,
    request: () => Promise<T>,
  ): Promise<Fetched<T>> {
    const value = await request();
    return { value, source: { endpoint, params, fetchedAt: new Date(this.now()).toISOString() } };
  }
}
