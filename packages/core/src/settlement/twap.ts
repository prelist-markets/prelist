import { RULES } from "../rules";

export interface Candle {
  /** Start of the 1-minute interval, unix seconds. */
  time: number;
  /** Last traded price in the interval, USD. */
  close: number;
}

export interface TwapResult {
  /** Time-weighted average price; null when a minute could not be priced. */
  value: number | null;
  /** Share of minutes in the window that had an actual candle. */
  coverage: number;
  minutes: number;
  valid: boolean;
}

/**
 * Time-weighted average price over [windowStart, windowEnd) from 1-minute
 * candles (market rules 4.1). Minutes without a trade carry the most recent
 * earlier close, looking back at most one hour before the window.
 */
export function computeTwap(input: {
  windowStart: number;
  windowEnd: number;
  candles: readonly Candle[];
}): TwapResult {
  const { windowStart, windowEnd, candles } = input;
  if (windowStart % 60 !== 0 || windowEnd % 60 !== 0 || windowEnd <= windowStart) {
    throw new RangeError("window bounds must be whole minutes with end after start");
  }

  const earliest = windowStart - RULES.settlement.lookbackSeconds;
  const closes = new Map<number, number>();
  for (const candle of candles) {
    if (candle.time % 60 !== 0)
      throw new RangeError(`candle time ${candle.time} is not a whole minute`);
    if (!(candle.close > 0) || !Number.isFinite(candle.close)) {
      throw new RangeError(`candle close must be positive, got ${candle.close}`);
    }
    if (closes.has(candle.time)) throw new RangeError(`duplicate candle at ${candle.time}`);
    if (candle.time >= earliest && candle.time < windowEnd) closes.set(candle.time, candle.close);
  }

  let carried: number | null = null;
  for (let t = earliest; t < windowStart; t += 60) carried = closes.get(t) ?? carried;

  const minutes = (windowEnd - windowStart) / 60;
  let sum = 0;
  let actual = 0;
  let priced = 0;
  for (let t = windowStart; t < windowEnd; t += 60) {
    const close = closes.get(t);
    if (close !== undefined) {
      carried = close;
      actual += 1;
    }
    if (carried !== null) {
      sum += carried;
      priced += 1;
    }
  }

  const coverage = actual / minutes;
  const complete = priced === minutes;
  return {
    value: complete ? sum / minutes : null,
    coverage,
    minutes,
    valid: complete && coverage >= RULES.settlement.minCoverage,
  };
}

/**
 * A TWAP priced in SOL, in USD: multiplied by the TWAP of SOL's reference pool over the same
 * window (market rules 4.1). Valid only when both are; coverage is the lower of the two.
 */
export function toUsdTwap(twap: TwapResult, solUsd: TwapResult | null): TwapResult {
  if (!solUsd) return { ...twap, value: null, valid: false };
  const value = twap.value !== null && solUsd.value !== null ? twap.value * solUsd.value : null;
  return {
    value,
    coverage: Math.min(twap.coverage, solUsd.coverage),
    minutes: twap.minutes,
    valid: twap.valid && solUsd.valid && value !== null,
  };
}
