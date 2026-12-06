/**
 * The market's forecast read off a ladder: each rung's YES price is P(V > strike), so
 * 1 − price is the cumulative probability at that strike. Quantiles are interpolated between
 * neighbouring strikes, linearly for prices and in log space for FDVs, which span decades.
 */

export interface ForecastBand {
  /** 25th percentile. */
  low: number;
  /** Median: the market's single best guess. */
  mid: number;
  /** 75th percentile. */
  high: number;
}

export interface ForecastPoint extends ForecastBand {
  /** Unix ms. */
  t: number;
  /** The token's price at that moment, when known (price ladders only). */
  spot: number | null;
}

/**
 * The value where the market's cumulative probability reaches `q`, or null when it can't be read:
 * prices out of order, or `q` beyond the outermost rungs (the ladder says nothing past them).
 */
export function impliedQuantile(
  strikes: readonly number[],
  yesPrices: readonly number[],
  q: number,
  scale: "linear" | "log" = "linear",
): number | null {
  if (strikes.length < 2 || strikes.length !== yesPrices.length) return null;
  const cdf = yesPrices.map((p) => 1 - p);
  for (let i = 1; i < cdf.length; i++) {
    if ((cdf[i] as number) < (cdf[i - 1] as number)) return null;
  }
  const f = (v: number) => (scale === "log" ? Math.log(v) : v);
  const inv = (v: number) => (scale === "log" ? Math.exp(v) : v);
  for (let i = 1; i < cdf.length; i++) {
    const lo = cdf[i - 1] as number;
    const hi = cdf[i] as number;
    if (q < lo || q > hi) continue;
    const a = f(strikes[i - 1] as number);
    const b = f(strikes[i] as number);
    // Two rungs at the same price: the step sits anywhere between them, so take the midpoint.
    const w = hi === lo ? 0.5 : (q - lo) / (hi - lo);
    return inv(a + w * (b - a));
  }
  return null;
}

export function forecastBand(
  strikes: readonly number[],
  yesPrices: readonly number[],
  scale: "linear" | "log" = "linear",
): ForecastBand | null {
  const low = impliedQuantile(strikes, yesPrices, 0.25, scale);
  const mid = impliedQuantile(strikes, yesPrices, 0.5, scale);
  const high = impliedQuantile(strikes, yesPrices, 0.75, scale);
  return low === null || mid === null || high === null ? null : { low, mid, high };
}
