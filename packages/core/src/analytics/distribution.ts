export interface RungQuote {
  strike: number;
  /** Marginal YES price from pool reserves, before fees, in [0, 1]. */
  yesPrice: number;
}

export interface PriceRange {
  /** Exclusive lower bound; null means unbounded below. */
  lower: number | null;
  /** Inclusive upper bound; null means unbounded above. */
  upper: number | null;
  probability: number;
}

export type ImpliedDistribution =
  | { ordered: true; ranges: PriceRange[] }
  | { ordered: false; violations: number[] };

/**
 * Probability of each price range implied by a ladder's rung prices
 * (market rules 6.1). Out-of-order prices are reported, not repaired.
 */
export function impliedDistribution(rungs: readonly RungQuote[]): ImpliedDistribution {
  if (rungs.length === 0) throw new RangeError("a ladder needs at least one rung");
  rungs.forEach((rung, i) => {
    if (!(rung.yesPrice >= 0 && rung.yesPrice <= 1)) {
      throw new RangeError(`rung ${i} price must be in [0, 1], got ${rung.yesPrice}`);
    }
    const previous = rungs[i - 1];
    if (previous && !(rung.strike > previous.strike)) {
      throw new RangeError("strikes must be strictly increasing");
    }
  });

  const violations: number[] = [];
  for (let i = 1; i < rungs.length; i++) {
    if ((rungs[i] as RungQuote).yesPrice > (rungs[i - 1] as RungQuote).yesPrice) violations.push(i);
  }
  if (violations.length > 0) return { ordered: false, violations };

  const first = rungs[0] as RungQuote;
  const last = rungs[rungs.length - 1] as RungQuote;
  const ranges: PriceRange[] = [
    { lower: null, upper: first.strike, probability: 1 - first.yesPrice },
  ];
  for (let i = 0; i < rungs.length - 1; i++) {
    const current = rungs[i] as RungQuote;
    const next = rungs[i + 1] as RungQuote;
    ranges.push({
      lower: current.strike,
      upper: next.strike,
      probability: current.yesPrice - next.yesPrice,
    });
  }
  ranges.push({ lower: last.strike, upper: null, probability: last.yesPrice });
  return { ordered: true, ranges };
}
