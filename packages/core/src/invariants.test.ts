import { describe, expect, it } from "vitest";
import { impliedDistribution } from "./analytics/distribution";
import { positionPayout } from "./analytics/positions";
import { planLaunchLadder, planPriceLadder } from "./ladder/build";
import { allocateLiquidity } from "./ladder/liquidity";
import { yearsFromSeconds } from "./ladder/volatility";
import { computeTwap } from "./settlement/twap";

const RUNS = 2_000;

/** Deterministic PRNG (mulberry32) so failures are reproducible. */
function random(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4_294_967_296;
  };
}

const logUniform = (next: () => number, min: number, max: number) =>
  Math.exp(Math.log(min) + next() * (Math.log(max) - Math.log(min)));

function expectLadderInvariants(plan: ReturnType<typeof planPriceLadder>): void {
  const { rungs } = plan;
  expect(rungs.length).toBeGreaterThanOrEqual(4);
  rungs.forEach((rung, i) => {
    expect(rung.strike).toBeGreaterThan(0);
    expect(rung.probability).toBeGreaterThanOrEqual(0);
    expect(rung.probability).toBeLessThanOrEqual(1);
    expect(rung.initialPriceBps).toBeGreaterThanOrEqual(200);
    expect(rung.initialPriceBps).toBeLessThanOrEqual(9_800);
    const previous = rungs[i - 1];
    if (previous) {
      expect(rung.strike).toBeGreaterThan(previous.strike);
      expect(rung.probability).toBeLessThanOrEqual(previous.probability);
      expect(rung.initialPriceBps).toBeLessThanOrEqual(previous.initialPriceBps);
    }
  });
}

describe("ladder construction invariants", () => {
  it("price ladders have ordered strikes and odds for any market", () => {
    const next = random(1);
    for (let i = 0; i < RUNS; i++) {
      expectLadderInvariants(
        planPriceLadder({
          spot: logUniform(next, 1e-6, 1e6),
          sigma: 0.05 + next() * 3,
          years: yearsFromSeconds(600 + next() * 30 * 86_400),
        }),
      );
    }
  });

  it("launch ladders have ordered strikes and odds for any fitted model", () => {
    const next = random(2);
    for (let i = 0; i < RUNS; i++) {
      expectLadderInvariants(
        planLaunchLadder({ median: logUniform(next, 1e5, 1e11), spread: 0.15 + next() * 2.35 }),
      );
    }
  });

  it("liquidity always sums to the budget", () => {
    const next = random(3);
    for (let i = 0; i < RUNS; i++) {
      const plan = planPriceLadder({ spot: 150, sigma: 0.6, years: yearsFromSeconds(86_400) });
      const strikes = plan.rungs.map((r) => r.strike);
      const budget = BigInt(Math.floor(next() * 1e12));
      const parts = allocateLiquidity(strikes, plan.median, budget);
      expect(parts.reduce((sum, p) => sum + p, 0n)).toBe(budget);
      for (const part of parts) expect(part >= 0n).toBe(true);
    }
  });
});

describe("settlement invariants", () => {
  it("a valid TWAP lies within the range of the prices it averages", () => {
    const next = random(4);
    const end = 1_796_227_200;
    for (let i = 0; i < RUNS; i++) {
      const start = end - 30 * 60;
      const candles = [];
      for (let t = start - 3_600; t < end; t += 60) {
        if (next() < 0.7) candles.push({ time: t, close: logUniform(next, 0.01, 1_000) });
      }
      const result = computeTwap({ windowStart: start, windowEnd: end, candles });
      expect(result.coverage).toBeGreaterThanOrEqual(0);
      expect(result.coverage).toBeLessThanOrEqual(1);
      if (result.value !== null) {
        const closes = candles.map((c) => c.close);
        expect(result.value).toBeGreaterThanOrEqual(Math.min(...closes) * (1 - 1e-12));
        expect(result.value).toBeLessThanOrEqual(Math.max(...closes) * (1 + 1e-12));
      }
    }
  });
});

describe("reading invariants", () => {
  it("ordered rung prices give a distribution that sums to 1", () => {
    const next = random(5);
    for (let i = 0; i < RUNS; i++) {
      const prices = Array.from({ length: 6 }, () => next()).sort((a, b) => b - a);
      const result = impliedDistribution(
        prices.map((yesPrice, k) => ({ strike: k + 1, yesPrice })),
      );
      if (!result.ordered) throw new Error("sorted prices must be ordered");
      const total = result.ranges.reduce((sum, r) => sum + r.probability, 0);
      expect(total).toBeCloseTo(1, 12);
      for (const range of result.ranges) expect(range.probability).toBeGreaterThanOrEqual(0);
    }
  });

  it("a range pays 2 exactly when the value is inside (lower, upper]", () => {
    const next = random(6);
    const strikes = [10, 20, 30, 40, 50, 60];
    for (let i = 0; i < RUNS; i++) {
      const lower = Math.floor(next() * 5);
      const upper = lower + 1 + Math.floor(next() * (5 - lower));
      const value = next() * 70;
      const inside = value > (strikes[lower] as number) && value <= (strikes[upper] as number);
      expect(positionPayout({ kind: "range", lower, upper }, strikes, value)).toBe(inside ? 2 : 1);
    }
  });
});
