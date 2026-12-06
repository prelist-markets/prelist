import { RULES } from "../rules";
import type { LadderKind } from "./decide";

export interface PoolCandidate {
  address: string;
  baseToken: string | null;
  quoteToken: string | null;
  /** USD, as reported by the data source; null when unknown. */
  liquidityUsd: number | null;
}

/**
 * Whether a pool pairs `token` with a trusted counter-token (market rules 4.3).
 * Liquidity is valued from both sides, so a pool against an unknown token can
 * report any liquidity; only pools against USD stablecoins (or SOL, for
 * launch ladders) are trusted.
 */
export function isTrustedPool(pool: PoolCandidate, token: string, kind: LadderKind): boolean {
  const other = counterToken(pool, token);
  if (other === null) return false;
  if ((RULES.trustedQuotes.usd as readonly string[]).includes(other)) return true;
  return kind === "launch" && other === RULES.trustedQuotes.sol;
}

/**
 * The token on the other side of the pool from `token`, which its candles are priced in
 * (market rules 4.1); null when the pool doesn't contain `token`.
 */
export function counterToken(pool: PoolCandidate, token: string): string | null {
  if (pool.baseToken === token) return pool.quoteToken;
  if (pool.quoteToken === token) return pool.baseToken;
  return null;
}

/** The least liquidity a reference or backup pool needs before it can settle alone (market rules 4.3). */
export function minPoolLiquidityUsd(kind: LadderKind): number {
  return kind === "launch"
    ? RULES.launchLadder.minPoolLiquidityUsd
    : RULES.settlement.minPoolLiquidityUsd;
}

/** The deepest trusted pool: the reference pool (market rules 3.1, 3.2). */
export function referencePool<P extends PoolCandidate>(
  pools: readonly P[],
  token: string,
  kind: LadderKind,
): P | null {
  return deepest(pools.filter((p) => isTrustedPool(p, token, kind)));
}

/**
 * The deepest trusted pool other than the reference pool with at least the
 * minimum liquidity: the backup pool (market rules 4.3).
 */
export function backupPool<P extends PoolCandidate>(
  pools: readonly P[],
  token: string,
  kind: LadderKind,
  referenceAddress: string,
): P | null {
  return deepest(
    pools.filter(
      (p) =>
        p.address !== referenceAddress &&
        isTrustedPool(p, token, kind) &&
        p.liquidityUsd !== null &&
        p.liquidityUsd >= minPoolLiquidityUsd(kind),
    ),
  );
}

function deepest<P extends PoolCandidate>(pools: readonly P[]): P | null {
  let best: P | null = null;
  for (const pool of pools) {
    if (pool.liquidityUsd === null) continue;
    if (best === null || pool.liquidityUsd > (best.liquidityUsd as number)) best = pool;
  }
  return best;
}
