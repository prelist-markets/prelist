import { RULES } from "../rules";

/**
 * Splits a budget (in USDC base units) across rungs. The two rungs nearest
 * the median in log distance get the higher weight. Remainders from flooring
 * go to the heaviest rungs first, so the parts always sum to the budget.
 */
export function allocateLiquidity(
  strikes: readonly number[],
  median: number,
  budget: bigint,
): bigint[] {
  if (strikes.length === 0) throw new RangeError("no strikes to allocate to");
  if (!(median > 0)) throw new RangeError("median must be positive");
  if (budget < 0n) throw new RangeError("budget must be non-negative");

  const byDistance = strikes
    .map((strike, index) => ({ index, distance: Math.abs(Math.log(strike / median)) }))
    .sort((a, b) => a.distance - b.distance || a.index - b.index);
  const heavy = new Set(byDistance.slice(0, 2).map((d) => d.index));

  // Weights scaled by 2 so they stay integers (1.5 → 3, 1 → 2).
  const weights = strikes.map((_, i) =>
    BigInt((heavy.has(i) ? RULES.liquidityWeights.nearMedian : RULES.liquidityWeights.other) * 2),
  );
  const total = weights.reduce((sum, w) => sum + w, 0n);
  const parts = weights.map((w) => (budget * w) / total);

  let remainder = budget - parts.reduce((sum, p) => sum + p, 0n);
  const order = [...byDistance.map((d) => d.index)];
  for (let i = 0; remainder > 0n; i = (i + 1) % order.length) {
    const index = order[i] as number;
    parts[index] = (parts[index] as bigint) + 1n;
    remainder -= 1n;
  }
  return parts;
}
