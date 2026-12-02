import { phi } from "../math/normal";
import { RULES } from "../rules";

/** P(V > K) for a price ladder: log-normal with zero drift. */
export function priceLadderProbability(
  spot: number,
  strike: number,
  sigma: number,
  years: number,
): number {
  assertPositive({ spot, strike, sigma, years });
  const sd = sigma * Math.sqrt(years);
  return phi((Math.log(spot / strike) - (sigma * sigma * years) / 2) / sd);
}

/** P(V > K) for a launch ladder: log-normal with median m and log-spread s. */
export function launchLadderProbability(median: number, spread: number, strike: number): number {
  assertPositive({ median, spread, strike });
  return phi((Math.log(median) - Math.log(strike)) / spread);
}

/** Clamps a probability and converts it to the pm-AMM starting price in basis points. */
export function toInitialPriceBps(probability: number): number {
  if (!(probability >= 0 && probability <= 1)) {
    throw new RangeError(`probability must be in [0, 1], got ${probability}`);
  }
  const { min, max } = RULES.probabilityBounds;
  return Math.round(Math.min(max, Math.max(min, probability)) * 10_000);
}

function assertPositive(values: Record<string, number>): void {
  for (const [name, value] of Object.entries(values)) {
    if (!(value > 0) || !Number.isFinite(value)) {
      throw new RangeError(`${name} must be a positive finite number, got ${value}`);
    }
  }
}
