import { RULES } from "../rules";
import { fullyDilutedValue } from "./fdv";
import type { TwapResult } from "./twap";

export type LadderKind = "price" | "launch";

export interface SettlementInput {
  kind: LadderKind;
  settleTime: number;
  now: number;
  /** TWAP of the reference pool, or null if the candles could not be fetched. */
  twap: TwapResult | null;
  /** Liquidity of the reference pool at settlement, USD. */
  poolLiquidityUsd: number | null;
  /** Aggregated on-chain token price, used as the fallback source. */
  aggregatedPriceUsd: number | null;
  /** Launch ladders only. */
  launched?: boolean;
  /** Launch ladders only: total supply in whole tokens at settlement. */
  totalSupply?: number | null;
  /** Price ladders only: independent price at settlement and whether this is the re-check. */
  crossCheck?: { priceUsd: number; isRecheck: boolean } | null;
}

export type PriceSource = "twap" | "aggregated";
export type Fallback = "thin-pool" | "low-coverage";

export type SettlementDecision =
  | { type: "resolve"; value: number; source: PriceSource; fallback: Fallback | null }
  | { type: "resolve-all-no"; reason: "not-launched" }
  | { type: "retry"; at: number; reason: "before-settle-time" | "no-price" | "low-coverage" }
  | { type: "wait"; at: number; reason: "cross-check" }
  | { type: "manual-review"; reason: "no-price" | "no-supply" | "cross-check-mismatch" };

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

  let price: number;
  let source: PriceSource;
  let fallback: Fallback | null = null;

  const thinPool =
    input.poolLiquidityUsd === null || input.poolLiquidityUsd < rules.minPoolLiquidityUsd;

  if (thinPool) {
    if (input.aggregatedPriceUsd === null) {
      return canRetry
        ? { type: "retry", at: retryAt, reason: "no-price" }
        : { type: "manual-review", reason: "no-price" };
    }
    price = input.aggregatedPriceUsd;
    source = "aggregated";
    fallback = "thin-pool";
  } else if (input.twap?.valid && input.twap.value !== null) {
    price = input.twap.value;
    source = "twap";
  } else if (canRetry) {
    return { type: "retry", at: retryAt, reason: "low-coverage" };
  } else if (input.aggregatedPriceUsd !== null) {
    price = input.aggregatedPriceUsd;
    source = "aggregated";
    fallback = "low-coverage";
  } else {
    return { type: "manual-review", reason: "no-price" };
  }

  if (kind === "price" && input.crossCheck) {
    const diff = Math.abs(price - input.crossCheck.priceUsd) / input.crossCheck.priceUsd;
    if (diff > rules.crossCheckMaxDiff) {
      return input.crossCheck.isRecheck
        ? { type: "manual-review", reason: "cross-check-mismatch" }
        : { type: "wait", at: now + rules.crossCheckWaitSeconds, reason: "cross-check" };
    }
  }

  if (kind === "launch") {
    const supply = input.totalSupply;
    if (supply === undefined || supply === null || !(supply > 0)) {
      return { type: "manual-review", reason: "no-supply" };
    }
    return { type: "resolve", value: fullyDilutedValue(price, supply), source, fallback };
  }
  return { type: "resolve", value: price, source, fallback };
}
