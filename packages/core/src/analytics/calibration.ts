export interface Forecast {
  probability: number;
  /** True when the rung resolved YES. */
  outcome: boolean;
}

export interface ReliabilityBin {
  lower: number;
  upper: number;
  count: number;
  /** Mean forecast probability in the bin; null when empty. */
  meanProbability: number | null;
  /** Share of forecasts in the bin that resolved YES; null when empty. */
  observedRate: number | null;
}

const BIN_COUNT = 10;

/** Mean squared error of probability forecasts; lower is better (market rules 8). */
export function brierScore(forecasts: readonly Forecast[]): number {
  if (forecasts.length === 0) throw new RangeError("need at least one forecast");
  return (
    forecasts.reduce(
      (sum, f) => sum + (validProbability(f.probability) - Number(f.outcome)) ** 2,
      0,
    ) / forecasts.length
  );
}

/** Ten equal-width probability bins comparing forecasts with outcomes. */
export function reliabilityBins(forecasts: readonly Forecast[]): ReliabilityBin[] {
  const bins = Array.from({ length: BIN_COUNT }, () => ({ count: 0, sumP: 0, yes: 0 }));
  for (const f of forecasts) {
    const p = validProbability(f.probability);
    const bin = bins[Math.min(Math.floor(p * BIN_COUNT), BIN_COUNT - 1)] as (typeof bins)[number];
    bin.count += 1;
    bin.sumP += p;
    bin.yes += Number(f.outcome);
  }
  return bins.map((b, i) => ({
    lower: i / BIN_COUNT,
    upper: (i + 1) / BIN_COUNT,
    count: b.count,
    meanProbability: b.count ? b.sumP / b.count : null,
    observedRate: b.count ? b.yes / b.count : null,
  }));
}

function validProbability(p: number): number {
  if (!(p >= 0 && p <= 1)) throw new RangeError(`probability must be in [0, 1], got ${p}`);
  return p;
}
