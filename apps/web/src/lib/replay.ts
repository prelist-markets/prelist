// Launch replays: the settlement engine run on past Solana launches from recorded CoinGecko
// inputs. Pure, so the page recomputes everything from the record on every render.

import {
  brierScore,
  computeTwap,
  fitLogNormal,
  fullyDilutedValue,
  launchLadderProbability,
  launchLadderStrikes,
  type Outcome,
  RULES,
  resolveRung,
  type TwapResult,
  toInitialPriceBps,
  toUsdTwap,
} from "@prelist/core";
import type { ReplayInputs, ReplayPool } from "@prelist/data";

const STABLES: readonly string[] = RULES.trustedQuotes.usd;
const SOL = RULES.trustedQuotes.sol;

export interface ReplayPoolResult {
  address: string;
  name: string;
  dex: string | null;
  counterToken: string;
  /** TWAP over the window in the pool's counter token. */
  twap: TwapResult;
  /** In USD: stablecoins at $1, SOL through SOL's own pool (market rules 4.1). */
  usd: TwapResult;
  /** Window volume in the counter token, used only to break ties. */
  volume: number;
}

/**
 * settled: a valid USD price and supply
 * no-price: no trusted pool traded in at least half the window's minutes (market rules 4.1)
 * no-sol-price: the token's price was valid only in SOL, and no SOL pool had minute history then
 * no-supply: CoinGecko has no total supply
 */
export type ReplayStatus = "settled" | "no-price" | "no-sol-price" | "no-supply";

export const STATUS_LABELS: Record<ReplayStatus, string> = {
  settled: "Settled",
  "no-price": "Held for review: too few trades",
  "no-sol-price": "Held for review: no SOL price",
  "no-supply": "Held for review: no supply",
};

export interface ReplayResult {
  mint: string;
  symbol: string;
  name: string;
  launchTime: number;
  settleTime: number;
  windowStart: number;
  /** Trusted pools, most minutes traded in the window first. */
  pools: ReplayPoolResult[];
  reference: ReplayPoolResult | null;
  /** SOL's own USD TWAP, when a SOL-quoted pool needed it. */
  solUsd: TwapResult | null;
  solPool: string | null;
  totalSupply: number | null;
  priceUsd: number | null;
  fdv: number | null;
  status: ReplayStatus;
  recordedAt: string;
  requests: number;
}

/**
 * Ranks pools by how many minutes of the window they traded, so the price comes from where the
 * launch actually traded. Stablecoin pools go before SOL pools on a tie (one conversion fewer),
 * then higher volume. Liquidity at the settlement time, which the live rules use, isn't available
 * for past dates.
 */
export function rankReplayPools(pools: readonly ReplayPoolResult[]): ReplayPoolResult[] {
  const stable = (pool: ReplayPoolResult) => (STABLES.includes(pool.counterToken) ? 0 : 1);
  return [...pools].sort(
    (a, b) => b.twap.coverage - a.twap.coverage || stable(a) - stable(b) || b.volume - a.volume,
  );
}

function windowTwap(pool: ReplayPool, windowStart: number, windowEnd: number): TwapResult {
  return computeTwap({
    windowStart,
    windowEnd,
    candles: pool.candles.map(([time, close]) => ({ time, close })),
  });
}

/** Runs the launch settlement (market rules 3.2, 4.1, 4.2) on recorded inputs. */
export function replayLaunch(inputs: ReplayInputs): ReplayResult {
  const settleTime = inputs.settleTime;
  const windowStart = settleTime - RULES.launchLadder.twapWindowSeconds;
  const hours = inputs.firstTrades.map((t) => t.hour).filter((h): h is number => h !== null);
  // SOL's price from whichever of its USD pools traded most in the window.
  const solCandidates = inputs.solPools.map((pool) => ({
    address: pool.address,
    twap: windowTwap(pool, windowStart, settleTime),
  }));
  const solBest = [...solCandidates].sort((a, b) => b.twap.coverage - a.twap.coverage)[0] ?? null;
  const solUsd = solBest?.twap ?? null;

  const pools = rankReplayPools(
    inputs.pools.map((pool) => {
      const twap = windowTwap(pool, windowStart, settleTime);
      return {
        address: pool.address,
        name: pool.name,
        dex: pool.dex,
        counterToken: pool.counterToken,
        twap,
        usd: pool.counterToken === SOL ? toUsdTwap(twap, solUsd) : twap,
        volume: pool.candles
          .filter(([time]) => time >= windowStart)
          .reduce((sum, [, , volume]) => sum + volume, 0),
      };
    }),
  );
  const reference = pools.find((pool) => pool.usd.valid && pool.usd.value !== null) ?? null;
  const priceUsd = reference?.usd.value ?? null;
  const supply = inputs.totalSupply;
  const fdv = priceUsd !== null && supply !== null ? fullyDilutedValue(priceUsd, supply) : null;

  return {
    mint: inputs.mint,
    symbol: inputs.symbol,
    name: inputs.name,
    launchTime: Math.min(...hours),
    settleTime,
    windowStart,
    pools,
    reference,
    solUsd: reference?.counterToken === SOL ? solUsd : null,
    solPool: reference?.counterToken === SOL ? (solBest?.address ?? null) : null,
    totalSupply: supply,
    priceUsd,
    fdv,
    status:
      priceUsd === null
        ? pools.some((pool) => pool.counterToken === SOL && pool.twap.valid)
          ? "no-sol-price"
          : "no-price"
        : fdv === null
          ? "no-supply"
          : "settled",
    recordedAt: inputs.recordedAt,
    requests: inputs.sources.length,
  };
}

export interface ReplayRung {
  strike: number;
  /** Starting YES price, 0–1, as the ladder would have opened (market rules 5.3). */
  probability: number;
  outcome: Outcome | null;
}

export interface ReplayLadder {
  /** Earlier launches whose day-one FDV was known before this one launched. */
  comps: { symbol: string; fdv: number }[];
  median: number;
  spread: number;
  rungs: ReplayRung[];
}

/**
 * The ladder each launch would have opened with, built only from launches that had settled
 * before it launched: no hindsight. Null when fewer than two earlier launches exist.
 */
export function replayLadder(
  target: ReplayResult,
  all: readonly ReplayResult[],
): ReplayLadder | null {
  const comps = all
    .filter((r) => r.mint !== target.mint && r.fdv !== null && r.settleTime <= target.launchTime)
    .map((r) => ({ symbol: r.symbol, fdv: r.fdv as number }));
  if (comps.length < 2) return null;
  const { median, spread } = fitLogNormal(comps.map((c) => c.fdv));
  const strikes = launchLadderStrikes(median, spread);
  return {
    comps,
    median,
    spread,
    rungs: strikes.map((strike) => ({
      strike,
      probability: toInitialPriceBps(launchLadderProbability(median, spread, strike)) / 10_000,
      outcome: target.fdv === null ? null : resolveRung(strike, target.fdv),
    })),
  };
}

export interface ReplaySummary {
  results: ReplayResult[];
  ladders: Map<string, ReplayLadder | null>;
  /** Over every resolved replayed rung; null when there are none. */
  brier: number | null;
  rungCount: number;
  calibration: CalibrationBin[];
}

export interface CalibrationBin {
  /** Forecast probability range, [from, to); the last bin includes 1. */
  from: number;
  to: number;
  /** Rungs whose starting YES probability fell in the range. */
  count: number;
  /** Mean forecast probability of those rungs; null when empty. */
  forecast: number | null;
  /** Share of those rungs that resolved YES; null when empty. */
  observed: number | null;
}

/** Groups forecasts into equal probability bins to compare forecast with outcome. */
export function calibration(
  forecasts: readonly { probability: number; outcome: boolean }[],
  bins = 5,
): CalibrationBin[] {
  return Array.from({ length: bins }, (_, i) => {
    const from = i / bins;
    const to = (i + 1) / bins;
    const inBin = forecasts.filter(
      (f) =>
        f.probability >= from && (f.probability < to || (i === bins - 1 && f.probability <= 1)),
    );
    const count = inBin.length;
    return {
      from,
      to,
      count,
      forecast: count ? inBin.reduce((sum, f) => sum + f.probability, 0) / count : null,
      observed: count ? inBin.filter((f) => f.outcome).length / count : null,
    };
  });
}

export function summarizeReplays(inputs: readonly ReplayInputs[]): ReplaySummary {
  const results = inputs.map(replayLaunch).sort((a, b) => a.launchTime - b.launchTime);
  const ladders = new Map(results.map((r) => [r.mint, replayLadder(r, results)] as const));
  const forecasts = [...ladders.values()].flatMap((ladder) =>
    (ladder?.rungs ?? [])
      .filter((rung) => rung.outcome !== null)
      .map((rung) => ({ probability: rung.probability, outcome: rung.outcome === "YES" })),
  );
  return {
    results,
    ladders,
    brier: forecasts.length > 0 ? brierScore(forecasts) : null,
    rungCount: forecasts.length,
    calibration: calibration(forecasts),
  };
}
