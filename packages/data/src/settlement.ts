import {
  backupPool,
  type Candle,
  type CrossCheckSource,
  computeTwap,
  counterToken,
  type LadderKind,
  RULES,
  referencePool,
  type TwapResult,
  toUsdTwap,
} from "@prelist/core";
import { minuteCandles } from "./candles";
import type { DataClient, Source } from "./client";
import { isTransient } from "./errors";
import { getPool, type PoolSnapshot, tokenPools } from "./pools";
import { getToken } from "./token";

export type SettlementRequest =
  /** Price ladders name their reference pool when they open (market rules 3.1). */
  | { kind: "price"; settleTime: number; token: string; pool: string }
  /** Launch ladders choose theirs at settlement (market rules 3.2). */
  | { kind: "launch"; settleTime: number; token: string };

export interface PoolTwap {
  pool: string;
  /** The pool's other token, which `candles` are priced in; null when unknown. */
  counterToken: string | null;
  /** In USD: USDC and USDT count as $1, and a SOL price is converted (market rules 4.1). */
  twap: TwapResult | null;
  /** Minute closes in the counter token, as published by the pool. */
  candles: Candle[];
}

/**
 * Everything `decideSettlement` needs from market data, plus what the
 * evidence record stores. The keeper adds `now` and whether a cross-check is
 * the re-check.
 */
export interface SettlementData {
  kind: LadderKind;
  settleTime: number;
  /** Null only for a launch ladder that hasn't launched. */
  reference: PoolTwap | null;
  poolLiquidityUsd: number | null;
  backup: PoolTwap | null;
  /** SOL's reference pool, priced in USDC, when a pool used is priced in SOL. */
  solUsd: PoolTwap | null;
  twap: TwapResult | null;
  backupTwap: TwapResult | null;
  /** Price ladders: the backup pool as cross-check until a Pyth feed is wired in. */
  crossCheck: { source: CrossCheckSource; priceUsd: number } | null;
  launched?: boolean;
  totalSupply?: number | null;
  sources: Source[];
  /** Transient failures that left an input null; the rules then retry or fall back. */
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
  const window =
    kind === "price" ? RULES.priceLadder.twapWindowSeconds : RULES.launchLadder.twapWindowSeconds;
  const windowStart = settleTime - window;

  /** The pool's TWAP in its counter token, before any conversion to USD. */
  const poolTwap = async (
    pool: string,
    priced: string,
    counter: string | null,
  ): Promise<PoolTwap> => {
    const result = await attempt(`candles ${pool}`, errors, () =>
      minuteCandles(client, {
        pool,
        token: priced,
        from: windowStart - RULES.settlement.lookbackSeconds,
        to: settleTime,
      }),
    );
    if (!result) return { pool, counterToken: counter, twap: null, candles: [] };
    sources.push(...result.sources);
    return {
      pool,
      counterToken: counter,
      candles: result.candles,
      twap: computeTwap({ windowStart, windowEnd: settleTime, candles: result.candles }),
    };
  };

  let launched: boolean | undefined;
  let totalSupply: number | null = null;
  let candidates: PoolSnapshot[] | null;
  let referenceAddress: string | null;
  let referenceLiquidity: number | null;
  let referenceCounter: string | null;

  if (request.kind === "launch") {
    // Not caught: an unknown launch status must stop the job, not resolve NO.
    const tokenData = await getToken(client, token);
    sources.push(tokenData.source);
    totalSupply = tokenData.value?.totalSupply ?? null;
    const pools = tokenData.value ? await tokenPools(client, token) : null;
    if (pools) sources.push(pools.source);
    // Only pools that existed before T count (market rules 3.2).
    candidates = (pools?.value ?? []).filter(
      (p) => p.createdAt === null || p.createdAt < settleTime,
    );
    const reference = referencePool(candidates, token, "launch");
    launched = reference !== null;
    referenceAddress = reference?.address ?? null;
    referenceLiquidity = reference?.liquidityUsd ?? null;
    referenceCounter = reference ? counterToken(reference, token) : null;
  } else {
    referenceAddress = request.pool;
    const [poolData, pools] = await Promise.all([
      attempt("reference pool", errors, () => getPool(client, request.pool)),
      attempt("token pools", errors, () => tokenPools(client, token)),
    ]);
    if (poolData) sources.push(poolData.source);
    if (pools) sources.push(pools.source);
    candidates = pools?.value ?? null;
    referenceLiquidity = poolData?.value?.liquidityUsd ?? null;
    // A price ladder's pool pairs the token with USDC or USDT, checked when the ladder opened.
    referenceCounter = poolData?.value ? counterToken(poolData.value, token) : null;
  }

  if (referenceAddress === null) {
    return {
      kind,
      settleTime,
      reference: null,
      poolLiquidityUsd: null,
      backup: null,
      solUsd: null,
      twap: null,
      backupTwap: null,
      crossCheck: null,
      launched: false,
      totalSupply,
      sources,
      errors,
    };
  }

  const backupCandidate = candidates ? backupPool(candidates, token, kind, referenceAddress) : null;
  const [reference, backup] = await Promise.all([
    poolTwap(referenceAddress, token, referenceCounter),
    backupCandidate
      ? poolTwap(backupCandidate.address, token, counterToken(backupCandidate, token))
      : Promise.resolve(null),
  ]);

  // Launch ladders may settle from a SOL pool: price SOL from its own deepest USDC/USDT pool.
  const sol = RULES.trustedQuotes.sol;
  const solUsd =
    reference.counterToken === sol || backup?.counterToken === sol
      ? await solReference(client, poolTwap, sources, errors)
      : null;
  const inUsd = (pool: PoolTwap | null): PoolTwap | null =>
    pool?.twap && pool.counterToken === sol
      ? { ...pool, twap: toUsdTwap(pool.twap, solUsd?.twap ?? null) }
      : pool;
  const referenceUsd = inUsd(reference) as PoolTwap;
  const backupUsd = inUsd(backup);

  const backupValue = backupUsd?.twap?.valid ? backupUsd.twap.value : null;
  return {
    kind,
    settleTime,
    reference: referenceUsd,
    poolLiquidityUsd: referenceLiquidity,
    backup: backupUsd,
    solUsd,
    twap: referenceUsd.twap,
    backupTwap: backupUsd?.twap ?? null,
    crossCheck:
      kind === "price" && backupValue !== null
        ? { source: "backup-twap", priceUsd: backupValue }
        : null,
    ...(kind === "launch" ? { launched: launched === true, totalSupply } : {}),
    sources,
    errors,
  };
}

/** SOL's reference pool and its TWAP in USDC or USDT over the same window. */
async function solReference(
  client: DataClient,
  poolTwap: (pool: string, priced: string, counter: string | null) => Promise<PoolTwap>,
  sources: Source[],
  errors: string[],
): Promise<PoolTwap | null> {
  const sol = RULES.trustedQuotes.sol;
  const pools = await attempt("SOL pools", errors, () => tokenPools(client, sol));
  if (!pools) return null;
  sources.push(pools.source);
  const pool = referencePool(pools.value, sol, "price");
  if (!pool) {
    errors.push("SOL pools: no trusted SOL pool");
    return null;
  }
  return poolTwap(pool.address, sol, counterToken(pool, sol));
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
