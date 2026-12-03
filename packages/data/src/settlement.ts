import { type Candle, computeTwap, type LadderKind, RULES, type TwapResult } from "@prelist/core";
import { minuteCandles } from "./candles";
import type { DataClient, Source } from "./client";
import { isTransient } from "./errors";
import { getPool, pickReferencePool, tokenPools } from "./pools";
import { aggregatedPrice, getToken } from "./token";

export interface SettlementRequest {
  kind: LadderKind;
  /** T, unix seconds. */
  settleTime: number;
  token: string;
  /**
   * Reference pool fixed in the ladder's rules. Launch ladders may leave it
   * null: the token's deepest USD- or SOL-quoted pool at settlement is used.
   */
  pool: string | null;
}

/**
 * Everything `decideSettlement` needs from market data, plus what the
 * evidence record stores. The keeper adds `now` and the cross-check.
 */
export interface SettlementData {
  kind: LadderKind;
  settleTime: number;
  pool: string | null;
  twap: TwapResult | null;
  poolLiquidityUsd: number | null;
  aggregatedPriceUsd: number | null;
  launched?: boolean;
  totalSupply?: number | null;
  candles: Candle[];
  sources: Source[];
  /** Transient failures that left an input null; the rules then retry. */
  errors: string[];
}

/**
 * Fetches settlement inputs for a ladder (market rules 4). Price inputs that
 * fail transiently become null, so the rules retry or fall back. Launch status
 * never degrades that way: a wrong "not launched" would resolve every rung NO,
 * so if it can't be determined this throws and the job runs again.
 */
export async function collectSettlementData(
  client: DataClient,
  request: SettlementRequest,
): Promise<SettlementData> {
  const { kind, settleTime, token } = request;
  const sources: Source[] = [];
  const errors: string[] = [];
  const base = { kind, settleTime, candles: [] as Candle[], sources, errors };

  let pool = request.pool;
  let totalSupply: number | null = null;

  if (kind === "launch") {
    const tokenData = await getToken(client, token);
    sources.push(tokenData.source);
    totalSupply = tokenData.value?.totalSupply ?? null;
    if (tokenData.value !== null && pool === null) {
      const pools = await tokenPools(client, token);
      sources.push(pools.source);
      pool = pickReferencePool(pools.value, token, "usd-or-sol")?.address ?? null;
    }
    if (tokenData.value === null || pool === null) {
      return {
        ...base,
        pool,
        twap: null,
        poolLiquidityUsd: null,
        aggregatedPriceUsd: null,
        launched: false,
        totalSupply,
      };
    }
  }
  if (pool === null) throw new Error("price ladders need a reference pool");

  const window =
    kind === "price" ? RULES.priceLadder.twapWindowSeconds : RULES.launchLadder.twapWindowSeconds;
  const windowStart = settleTime - window;

  const [candleData, poolData, priceData] = await Promise.all([
    attempt("candles", errors, () =>
      minuteCandles(client, {
        pool,
        token,
        from: windowStart - RULES.settlement.lookbackSeconds,
        to: settleTime,
      }),
    ),
    kind === "launch"
      ? getPool(client, pool)
      : attempt("pool", errors, () => getPool(client, pool)),
    attempt("aggregated price", errors, () => aggregatedPrice(client, token)),
  ]);

  if (candleData) sources.push(...candleData.sources);
  if (poolData) sources.push(poolData.source);
  if (priceData) sources.push(priceData.source);

  const poolSnapshot = poolData?.value ?? null;
  // Tradable at T means the pool existed before T. A pool we can't date still counts.
  const launched =
    poolSnapshot !== null &&
    (poolSnapshot.createdAt === null || poolSnapshot.createdAt < settleTime);

  const candles = candleData?.candles ?? [];
  const twap = candleData ? computeTwap({ windowStart, windowEnd: settleTime, candles }) : null;

  return {
    ...base,
    pool,
    twap,
    candles,
    poolLiquidityUsd: poolSnapshot?.liquidityUsd ?? null,
    aggregatedPriceUsd: priceData?.value ?? null,
    ...(kind === "launch" ? { launched, totalSupply } : {}),
  };
}

async function attempt<T>(
  label: string,
  errors: string[],
  run: () => Promise<T>,
): Promise<T | null> {
  try {
    return await run();
  } catch (err) {
    if (!isTransient(err)) throw err;
    errors.push(`${label}: ${err instanceof Error ? err.message : String(err)}`);
    return null;
  }
}
