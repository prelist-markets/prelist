import { describe, expect, it } from "vitest";
import { brierScore, reliabilityBins } from "./calibration";
import { fitLogNormal, selectComps } from "./comps";
import { impliedDistribution } from "./distribution";
import { type Position, positionCost, positionLegs, positionPayout } from "./positions";

const STRIKES = [100e6, 250e6, 500e6, 1_000e6];
const PRICES = [0.85, 0.62, 0.35, 0.12];
const QUOTES = STRIKES.map((strike, i) => ({ strike, yesPrice: PRICES[i] as number }));

describe("impliedDistribution", () => {
  it("derives the probability of every range from neighbouring rungs", () => {
    const result = impliedDistribution(QUOTES);
    if (!result.ordered) throw new Error("expected ordered prices");
    const { ranges } = result;
    expect(ranges.map((r) => [r.lower, r.upper])).toEqual([
      [null, 100e6],
      [100e6, 250e6],
      [250e6, 500e6],
      [500e6, 1_000e6],
      [1_000e6, null],
    ]);
    const expected = [0.15, 0.23, 0.27, 0.23, 0.12];
    ranges.forEach((r, i) => {
      expect(r.probability).toBeCloseTo(expected[i] as number, 12);
    });
    expect(ranges.reduce((sum, r) => sum + r.probability, 0)).toBeCloseTo(1, 12);
  });

  it("reports out-of-order prices instead of a distribution (edge case 10)", () => {
    const quotes = [
      { strike: 1, yesPrice: 0.6 },
      { strike: 2, yesPrice: 0.7 },
      { strike: 3, yesPrice: 0.2 },
    ];
    expect(impliedDistribution(quotes)).toEqual({ ordered: false, violations: [1] });
  });

  it("allows equal neighbouring prices as a zero-probability range", () => {
    const result = impliedDistribution([
      { strike: 1, yesPrice: 0.5 },
      { strike: 2, yesPrice: 0.5 },
    ]);
    expect(result).toMatchObject({ ordered: true });
  });

  it("rejects invalid ladders", () => {
    expect(() => impliedDistribution([])).toThrow(RangeError);
    expect(() => impliedDistribution([{ strike: 1, yesPrice: 1.1 }])).toThrow(RangeError);
    expect(() =>
      impliedDistribution([
        { strike: 2, yesPrice: 0.5 },
        { strike: 1, yesPrice: 0.4 },
      ]),
    ).toThrow(RangeError);
  });
});

describe("positions", () => {
  const above: Position = { kind: "above", rung: 2 };
  const below: Position = { kind: "below", rung: 1 };
  const range: Position = { kind: "range", lower: 1, upper: 2 };

  it("maps positions to rung legs", () => {
    expect(positionLegs(above)).toEqual([{ rung: 2, side: "YES" }]);
    expect(positionLegs(below)).toEqual([{ rung: 1, side: "NO" }]);
    expect(positionLegs(range)).toEqual([
      { rung: 1, side: "YES" },
      { rung: 2, side: "NO" },
    ]);
  });

  it("prices each position from marginal YES prices", () => {
    expect(positionCost(above, PRICES)).toBeCloseTo(0.35, 12);
    expect(positionCost(below, PRICES)).toBeCloseTo(0.38, 12);
    // 0.62 + (1 - 0.35): net exposure 0.27 for a payout of 1 inside the range.
    expect(positionCost(range, PRICES)).toBeCloseTo(1.27, 12);
  });

  it("pays 2 inside a range and 1 outside it", () => {
    expect(positionPayout(range, STRIKES, 200e6)).toBe(1);
    expect(positionPayout(range, STRIKES, 300e6)).toBe(2);
    expect(positionPayout(range, STRIKES, 500e6)).toBe(2);
    expect(positionPayout(range, STRIKES, 500_000_001)).toBe(1);
  });

  it("follows the strict-inequality rule at the strike", () => {
    expect(positionPayout(above, STRIKES, 500e6)).toBe(0);
    expect(positionPayout(below, STRIKES, 250e6)).toBe(1);
  });

  it("rejects malformed positions", () => {
    expect(() => positionLegs({ kind: "range", lower: 2, upper: 2 })).toThrow(RangeError);
    expect(() => positionCost({ kind: "above", rung: 9 }, PRICES)).toThrow(RangeError);
  });
});

// Reference values computed in Python (statistics.mean, statistics.stdev).
describe("comparable-launch fit", () => {
  it("fits median and spread on the log scale", () => {
    const fit = fitLogNormal([78e6, 136e6, 223e6, 354e6, 533e6, 885e6, 120e6, 410e6]);
    expect(fit.median).toBeCloseTo(257_674_921.4507146, 4);
    expect(fit.spread).toBeCloseTo(0.8288220201108697, 12);
    expect(fit.count).toBe(8);
  });

  it("uses a segment only when it has at least 15 comps", () => {
    const all = Array.from({ length: 40 }, (_, i) => (i + 1) * 1e6);
    expect(selectComps(all.slice(0, 14), all).scope).toBe("all");
    expect(selectComps(all.slice(0, 15), all).scope).toBe("segment");
  });

  it("rejects too few or non-positive values", () => {
    expect(() => fitLogNormal([1e6])).toThrow(RangeError);
    expect(() => fitLogNormal([1e6, 0])).toThrow(RangeError);
  });
});

describe("calibration", () => {
  const forecasts = [
    { probability: 0.9, outcome: true },
    { probability: 0.7, outcome: true },
    { probability: 0.35, outcome: false },
    { probability: 0.1, outcome: false },
    { probability: 0.6, outcome: false },
  ];

  it("computes the Brier score", () => {
    expect(brierScore(forecasts)).toBeCloseTo(0.1185, 12);
    expect(brierScore([{ probability: 1, outcome: true }])).toBe(0);
  });

  it("groups forecasts into ten bins, with 1.0 in the top bin", () => {
    const bins = reliabilityBins([...forecasts, { probability: 1, outcome: true }]);
    expect(bins).toHaveLength(10);
    expect(bins[9]).toMatchObject({ count: 2, observedRate: 1 });
    expect(bins[9]?.meanProbability).toBeCloseTo(0.95, 12);
    expect(bins[6]).toMatchObject({ count: 1, observedRate: 0 });
    expect(bins[0]).toMatchObject({ count: 0, meanProbability: null, observedRate: null });
  });

  it("rejects invalid input", () => {
    expect(() => brierScore([])).toThrow(RangeError);
    expect(() => reliabilityBins([{ probability: -0.1, outcome: true }])).toThrow(RangeError);
  });
});
