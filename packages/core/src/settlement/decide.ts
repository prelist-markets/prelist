import { RULES } from "../rules";
import { fullyDilutedValue } from "./fdv";
import { minPoolLiquidityUsd } from "./pools";
import type { TwapResult } from "./twap";

export type LadderKind = "price" | "launch";

export type PriceSource = "twap" | "backup-twap";
export type CrossCheckSource = "pyth" | "backup-twap";
export type Fallback = "thin-pool" | "low-coverage";

export interface SettlementInput {
  kind: LadderKind;
  settleTime: number;
  now: number;
  /** TWAP of the reference pool, or null if the candles could not be fetched. */
  twap: TwapResult | null;
  /** Liquidity of the reference pool at settlement, USD. */
  poolLiquidityUsd: number | null;
  /** TWAP of the backup pool (market rules 4.3), or null when there is none or its candles failed. */
  backupTwap: TwapResult | null;
  /** Launch ladders only. */
  launched?: boolean;
  /** Launch ladders only: total supply in whole tokens at settlement. */
  totalSupply?: number | null;
  /** Price ladders only: the independent price over the window and whether this is the re-check. */
  crossCheck?: { source: CrossCheckSource; priceUsd: number; isRecheck: boolean } | null;
}

export type SettlementDecision =
  | {
      type: "resolve";
      value: number;
      source: PriceSource;
      fallback: Fallback | null;
      /** The cross-check that passed, or null when it was skipped. */
      crossCheck: { source: CrossCheckSource; diff: number } | null;
    }
  | { type: "resolve-all-no"; reason: "not-launched" }
  | { type: "retry"; at: number; reason: "before-settle-time" | "no-price" | "low-coverage" }
  | { type: "wait"; at: number; reason: "cross-check" }
  | { type: "manual-review"; reason: "no-price" | "no-supply" | "cross-check-mismatch" };

function usable(twap: TwapResult | null): twap is TwapResult & { value: number } {
  return twap?.valid === true && twap.value !== null;
}

/**
 * Decides the next settlement action for a ladder (market rules 4.3).
 * Pure and deterministic: the keeper calls it again on every retry.
 */
export function decideSettlement(input: SettlementInput): SettlementDecision {
  const { settlement: rules } = RULES;
  const { kind, settleTime, now } = input;

  if (now < settleTime) return { type: "retry", at: settleTime, reason: "before-settle-time" };
  if (kind === "launch" && input.launched !== true) {
    return { type: "resolve-all-no", reason: "not-launched" };
  }

  const elapsed = now - settleTime;
  const canRetry = elapsed < rules.retryWindowSeconds;
  const retryAt = now + rules.retryIntervalSeconds;
  const backup = usable(input.backupTwap) ? input.backupTwap.value : null;

  let price: number;
  let source: PriceSource;
  let fallback: Fallback | null = null;

  const thinPool =
    input.poolLiquidityUsd === null || input.poolLiquidityUsd < minPoolLiquidityUsd(kind);

  if (thinPool) {
    if (backup === null) {
      return canRetry
        ? { type: "retry", at: retryAt, reason: "no-price" }
        : { type: "manual-review", reason: "no-price" };
    }
    price = backup;
    source = "backup-twap";
    fallback = "thin-pool";
  } else if (usable(input.twap)) {
    price = input.twap.value;
    source = "twap";
  } else if (canRetry) {
    return { type: "retry", at: retryAt, reason: "low-coverage" };
  } else if (backup !== null) {
    price = backup;
    source = "backup-twap";
    fallback = "low-coverage";
  } else {
    return { type: "manual-review", reason: "no-price" };
  }

  // A source is never checked against itself (edge case 12).
  const check = kind === "price" && input.crossCheck?.source !== source ? input.crossCheck : null;
  let crossCheck: { source: CrossCheckSource; diff: number } | null = null;
  if (check) {
    const diff = Math.abs(price - check.priceUsd) / check.priceUsd;
    if (diff > rules.crossCheckMaxDiff) {
      return check.isRecheck
        ? { type: "manual-review", reason: "cross-check-mismatch" }
        : { type: "wait", at: now + rules.crossCheckWaitSeconds, reason: "cross-check" };
    }
    crossCheck = { source: check.source, diff };
  }

  if (kind === "launch") {
    const supply = input.totalSupply;
    if (supply === undefined || supply === null || !(supply > 0)) {
      return { type: "manual-review", reason: "no-supply" };
    }
    return {
      type: "resolve",
      value: fullyDilutedValue(price, supply),
      source,
      fallback,
      crossCheck,
    };
  }
  return { type: "resolve", value: price, source, fallback, crossCheck };
}
