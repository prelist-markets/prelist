import { describe, expect, it } from "vitest";
import { planLaunchLadder, planPriceLadder } from "./build";
import { allocateLiquidity } from "./liquidity";
import { launchLadderProbability, priceLadderProbability, toInitialPriceBps } from "./odds";
import { launchLadderStrikes, priceLadderStrikes } from "./strikes";
import { annualisedVolatility, yearsFromSeconds } from "./volatility";

const ONE_DAY = yearsFromSeconds(86_400);

// Reference values computed independently in Python (statistics.NormalDist, math).
describe("annualisedVolatility", () => {
  it("matches the sample standard deviation of hourly log returns × √8760", () => {
    const closes = [100, 101, 99.5, 100.25, 102, 101.1, 100.7, 103];
    expect(annualisedVolatility(closes)).toBeCloseTo(1.30038665610067, 12);
  });

  it("is zero for a constant series", () => {
    expect(annualisedVolatility([5, 5, 5, 5])).toBe(0);
  });

  it("rejects short or non-positive series", () => {
    expect(() => annualisedVolatility([1, 2])).toThrow(RangeError);
    expect(() => annualisedVolatility([1, 0, 2])).toThrow(RangeError);
  });
});

describe("price ladder (market rules 5.1 example: S = 150, σ = 60%, one day)", () => {
  it("builds the documented strikes", () => {
    expect(priceLadderStrikes(150, 0.6, ONE_DAY)).toEqual([143, 146, 149, 151, 154, 157]);
  });

  it("prices each strike with the zero-drift log-normal model", () => {
    const expected = [
      0.9339702038244437, 0.8009261691541156, 0.5781979427524628, 0.4101046700451777,
      0.19663880384167493, 0.07105002339913008,
    ];
    const strikes = [143, 146, 149, 151, 154, 157];
    strikes.forEach((strike, i) => {
      expect(priceLadderProbability(150, strike, 0.6, ONE_DAY)).toBeCloseTo(
        expected[i] as number,
        12,
      );
    });
  });

  it("plans rungs with starting prices in basis points", () => {
    const plan = planPriceLadder({ spot: 150, sigma: 0.6, years: ONE_DAY });
    expect(plan.rungs.map((r) => r.initialPriceBps)).toEqual([9340, 8009, 5782, 4101, 1966, 711]);
    expect(plan.median).toBeCloseTo(149.9260456340822, 10);
  });

  it("keeps at least four distinct, ordered strikes on very short horizons", () => {
    const strikes = priceLadderStrikes(1.0, 0.05, yearsFromSeconds(600));
    expect(strikes.length).toBeGreaterThanOrEqual(4);
    expect(new Set(strikes).size).toBe(strikes.length);
    expect([...strikes].sort((a, b) => a - b)).toEqual(strikes);
  });

  it("produces strictly decreasing odds as strikes rise", () => {
    const plan = planPriceLadder({ spot: 2.37, sigma: 1.1, years: yearsFromSeconds(7 * 86_400) });
    for (let i = 1; i < plan.rungs.length; i++) {
      expect(plan.rungs[i]?.probability).toBeLessThan(plan.rungs[i - 1]?.probability as number);
    }
  });

  it("rejects non-positive inputs", () => {
    expect(() => priceLadderStrikes(0, 0.6, ONE_DAY)).toThrow(RangeError);
    expect(() => priceLadderStrikes(150, 0, ONE_DAY)).toThrow(RangeError);
    expect(() => priceLadderProbability(150, 0, 0.6, ONE_DAY)).toThrow(RangeError);
  });
});

describe("launch ladder (median $250M, spread 0.9)", () => {
  it("rounds quantile strikes to nice values", () => {
    expect(launchLadderStrikes(250e6, 0.9)).toEqual([75e6, 125e6, 200e6, 400e6, 500e6, 1_000e6]);
  });

  it("prices strikes from the fitted log-normal", () => {
    const expected = [
      0.9095106292770332, 0.7793985539169286, 0.5979085322106007, 0.30075640398604386,
      0.22060144608307025, 0.061740324518399003,
    ];
    const strikes = [75e6, 125e6, 200e6, 400e6, 500e6, 1_000e6];
    strikes.forEach((strike, i) => {
      expect(launchLadderProbability(250e6, 0.9, strike)).toBeCloseTo(expected[i] as number, 12);
    });
    const plan = planLaunchLadder({ median: 250e6, spread: 0.9 });
    expect(plan.rungs.map((r) => r.initialPriceBps)).toEqual([9095, 7794, 5979, 3008, 2206, 617]);
  });

  it("falls back to significant figures when nice values collide", () => {
    const strikes = launchLadderStrikes(123e6, 0.12);
    expect(strikes.length).toBeGreaterThanOrEqual(4);
    expect(new Set(strikes).size).toBe(strikes.length);
  });

  it("rejects a spread too narrow to separate strikes", () => {
    expect(() => launchLadderStrikes(123_456_789, 0.0001)).toThrow(RangeError);
  });
});

describe("toInitialPriceBps", () => {
  it.each([
    [0, 200],
    [0.01, 200],
    [0.02, 200],
    [0.5, 5000],
    [0.98, 9800],
    [0.999, 9800],
    [1, 9800],
    [0.12345, 1235],
  ])("toInitialPriceBps(%d) = %d", (p, bps) => {
    expect(toInitialPriceBps(p)).toBe(bps);
  });

  it("stays inside the pm-AMM range of 100–9900 bps", () => {
    for (let p = 0; p <= 1; p += 0.001) {
      const bps = toInitialPriceBps(p);
      expect(bps).toBeGreaterThanOrEqual(100);
      expect(bps).toBeLessThanOrEqual(9900);
    }
  });

  it("rejects values outside [0, 1]", () => {
    expect(() => toInitialPriceBps(-0.1)).toThrow(RangeError);
    expect(() => toInitialPriceBps(Number.NaN)).toThrow(RangeError);
  });
});

describe("allocateLiquidity", () => {
  const strikes = [143, 146, 149, 151, 154, 157];

  it("weights the two rungs nearest the median at 1.5×", () => {
    // Weights 1, 1, 1.5, 1.5, 1, 1 over a total of 7.
    expect(allocateLiquidity(strikes, 150, 7_000_000n)).toEqual([
      1_000_000n,
      1_000_000n,
      1_500_000n,
      1_500_000n,
      1_000_000n,
      1_000_000n,
    ]);
  });

  it("always sums exactly to the budget", () => {
    for (const budget of [0n, 1n, 5n, 999_999n, 123_456_789n]) {
      const parts = allocateLiquidity(strikes, 150, budget);
      expect(parts.reduce((sum, p) => sum + p, 0n)).toBe(budget);
    }
  });

  it("gives remainders to the rungs nearest the median first", () => {
    // 151 is nearer to 150 than 149 in log distance, so it gets the remainder.
    const parts = allocateLiquidity(strikes, 150, 15n);
    expect(parts).toEqual([2n, 2n, 3n, 4n, 2n, 2n]);
  });
});
