import normalCdf from "@stdlib/stats-base-dists-normal-cdf";
import normalQuantile from "@stdlib/stats-base-dists-normal-quantile";

const standardCdf = normalCdf.factory(0, 1);
const standardQuantile = normalQuantile.factory(0, 1);

/** Standard normal CDF, Φ(x). */
export function phi(x: number): number {
  return standardCdf(x);
}

/** Inverse standard normal CDF, Φ⁻¹(p), for p in (0, 1). */
export function phiInverse(p: number): number {
  if (!(p > 0 && p < 1)) throw new RangeError(`phiInverse expects p in (0, 1), got ${p}`);
  return standardQuantile(p);
}
