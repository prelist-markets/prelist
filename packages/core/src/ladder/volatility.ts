import { RULES } from "../rules";

/**
 * Annualised volatility from hourly closes, oldest first: the sample standard
 * deviation of hourly log returns, scaled by √8760.
 */
export function annualisedVolatility(hourlyCloses: readonly number[]): number {
  if (hourlyCloses.length < 3) {
    throw new RangeError("need at least 3 hourly closes to estimate volatility");
  }
  const returns: number[] = [];
  for (let i = 1; i < hourlyCloses.length; i++) {
    const previous = hourlyCloses[i - 1] as number;
    const current = hourlyCloses[i] as number;
    if (!(previous > 0) || !(current > 0)) {
      throw new RangeError(`hourly closes must be positive, got ${previous} and ${current}`);
    }
    returns.push(Math.log(current / previous));
  }

  const mean = returns.reduce((sum, r) => sum + r, 0) / returns.length;
  const variance = returns.reduce((sum, r) => sum + (r - mean) ** 2, 0) / (returns.length - 1);
  return Math.sqrt(variance) * Math.sqrt(RULES.hoursPerYear);
}

/** Converts a duration in seconds to years. */
export function yearsFromSeconds(seconds: number): number {
  return seconds / RULES.secondsPerYear;
}
