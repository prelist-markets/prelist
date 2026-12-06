import { describe, expect, it } from "vitest";
import { decideSettlement, type SettlementInput } from "./decide";
import { fullyDilutedValue, wholeTokenSupply } from "./fdv";
import { pendingAllNo, pendingResolutions, resolveRung } from "./resolve";
import { launchSettlement, nextDailySettlement, nextWeeklySettlement } from "./schedule";
import { type Candle, computeTwap, type TwapResult, toUsdTwap } from "./twap";

// Unix timestamps computed independently with Python's datetime (UTC).
const WED_1000 = 1_796_205_600; // 2026-12-02 10:00
const WED_1550 = 1_796_226_600; // 2026-12-02 15:50
const WED_1551 = 1_796_226_660; // 2026-12-02 15:51
const WED_1600 = 1_796_227_200; // 2026-12-02 16:00
const THU_1600 = 1_796_313_600; // 2026-12-03 16:00
const FRI_1550 = 1_796_399_400; // 2026-12-04 15:50
const FRI_1551 = 1_796_399_460; // 2026-12-04 15:51
const FRI_1600 = 1_796_400_000; // 2026-12-04 16:00
const NEXT_FRI_1600 = 1_797_004_800; // 2026-12-11 16:00
const THU_235959 = 1_796_947_199; // 2026-12-10 23:59:59
const FRI_0000 = 1_796_947_200; // 2026-12-11 00:00
const SAT_1600 = 1_797_091_200; // 2026-12-12 16:00

describe("settlement schedule", () => {
  it("uses today's 16:00 UTC close when at least 10 minutes remain", () => {
    expect(nextDailySettlement(WED_1000)).toBe(WED_1600);
    expect(nextDailySettlement(WED_1550)).toBe(WED_1600);
  });

  it("rolls to tomorrow when less than the minimum lead remains", () => {
    expect(nextDailySettlement(WED_1551)).toBe(THU_1600);
    expect(nextDailySettlement(WED_1600)).toBe(THU_1600);
  });

  it("settles weekly ladders on Friday at 16:00 UTC", () => {
    expect(nextWeeklySettlement(WED_1000)).toBe(FRI_1600);
    expect(nextWeeklySettlement(FRI_1550)).toBe(FRI_1600);
    expect(nextWeeklySettlement(FRI_1551)).toBe(NEXT_FRI_1600);
    expect(nextWeeklySettlement(FRI_1600)).toBe(NEXT_FRI_1600);
  });

  it("settles launch ladders at 16:00 UTC on the calendar day after launch", () => {
    expect(launchSettlement(THU_235959)).toBe(NEXT_FRI_1600);
    expect(launchSettlement(FRI_0000)).toBe(SAT_1600);
  });
});

describe("computeTwap", () => {
  const T = WED_1600;
  const start = T - 300;
  const minute = (offset: number, close: number): Candle => ({ time: start + offset * 60, close });

  it("averages minute closes over the window with equal weights", () => {
    const candles = [
      minute(0, 100),
      minute(1, 101),
      minute(2, 102),
      minute(3, 103),
      minute(4, 104),
    ];
    const result = computeTwap({ windowStart: start, windowEnd: T, candles });
    expect(result).toEqual({ value: 102, coverage: 1, minutes: 5, valid: true });
  });

  it("carries the last close forward through minutes without trades (edge case 2)", () => {
    const candles = [minute(0, 100), minute(2, 110), minute(4, 120)];
    const result = computeTwap({ windowStart: start, windowEnd: T, candles });
    // Minutes priced 100, 100, 110, 110, 120.
    expect(result.value).toBe(108);
    expect(result.coverage).toBe(0.6);
    expect(result.valid).toBe(true);
  });

  it("carries a close from up to one hour before the window", () => {
    const candles = [
      { time: start - 3_600, close: 90 },
      minute(2, 100),
      minute(3, 100),
      minute(4, 100),
    ];
    const result = computeTwap({ windowStart: start, windowEnd: T, candles });
    expect(result.value).toBe(96);
    expect(result.valid).toBe(true);
  });

  it("ignores closes older than the lookback and leaves the window unpriced", () => {
    const candles = [{ time: start - 3_660, close: 90 }, minute(3, 100), minute(4, 100)];
    const result = computeTwap({ windowStart: start, windowEnd: T, candles });
    expect(result.value).toBeNull();
    expect(result.valid).toBe(false);
  });

  it("is invalid below 50% coverage (edge case 3)", () => {
    const candles = [minute(0, 100), minute(1, 100)];
    const result = computeTwap({ windowStart: start, windowEnd: T, candles });
    expect(result.coverage).toBe(0.4);
    expect(result.value).toBe(100);
    expect(result.valid).toBe(false);
  });

  it("is valid at exactly 50% coverage", () => {
    const tenMinutes = T - 600;
    const candles = [0, 2, 4, 6, 8].map((i) => ({ time: tenMinutes + i * 60, close: 50 }));
    const result = computeTwap({ windowStart: tenMinutes, windowEnd: T, candles });
    expect(result.coverage).toBe(0.5);
    expect(result.valid).toBe(true);
  });

  it("ignores candles at or after the window end", () => {
    const candles = [
      minute(0, 100),
      minute(1, 100),
      minute(2, 100),
      minute(3, 100),
      minute(4, 100),
    ];
    const late = { time: T, close: 1_000 };
    expect(
      computeTwap({ windowStart: start, windowEnd: T, candles: [...candles, late] }).value,
    ).toBe(100);
  });

  it("rejects malformed input", () => {
    expect(() => computeTwap({ windowStart: start + 1, windowEnd: T, candles: [] })).toThrow(
      RangeError,
    );
    expect(() => computeTwap({ windowStart: T, windowEnd: T, candles: [] })).toThrow(RangeError);
    expect(() =>
      computeTwap({ windowStart: start, windowEnd: T, candles: [{ time: start + 1, close: 1 }] }),
    ).toThrow(RangeError);
    expect(() =>
      computeTwap({ windowStart: start, windowEnd: T, candles: [minute(0, 0)] }),
    ).toThrow(RangeError);
    expect(() =>
      computeTwap({ windowStart: start, windowEnd: T, candles: [minute(0, 1), minute(0, 2)] }),
    ).toThrow(RangeError);
  });
});

describe("FDV", () => {
  it("converts raw supply to whole tokens exactly", () => {
    expect(wholeTokenSupply(1_000_000_000_000_000n, 6)).toBe(1_000_000_000);
    expect(wholeTokenSupply(999_846_202_569_505n, 6)).toBe(999_846_202.569505);
    expect(wholeTokenSupply(5n, 0)).toBe(5);
  });

  it("multiplies price by whole-token supply", () => {
    expect(fullyDilutedValue(0.25, 1_000_000_000)).toBe(250_000_000);
  });

  it("rejects invalid input", () => {
    expect(() => wholeTokenSupply(-1n, 6)).toThrow(RangeError);
    expect(() => wholeTokenSupply(1n, 1.5)).toThrow(RangeError);
    expect(() => fullyDilutedValue(Number.NaN, 1)).toThrow(RangeError);
  });
});

describe("resolveRung", () => {
  it("resolves YES only when the value is strictly above the strike (edge case 1)", () => {
    expect(resolveRung(150, 150.01)).toBe("YES");
    expect(resolveRung(150, 150)).toBe("NO");
    expect(resolveRung(150, 149.99)).toBe("NO");
  });

  it("skips rungs that are already resolved (edge case 7)", () => {
    const rungs = [
      { strike: 143, resolved: true },
      { strike: 149, resolved: false },
      { strike: 151, resolved: false },
    ];
    expect(pendingResolutions(rungs, 150)).toEqual([
      { index: 1, outcome: "YES" },
      { index: 2, outcome: "NO" },
    ]);
    expect(pendingAllNo(rungs)).toEqual([
      { index: 1, outcome: "NO" },
      { index: 2, outcome: "NO" },
    ]);
  });
});

describe("decideSettlement", () => {
  const goodTwap = { value: 150.4, coverage: 1, minutes: 5, valid: true };
  const lowTwap = { value: 150.4, coverage: 0.2, minutes: 5, valid: false };
  const backupTwap = { value: 150.3, coverage: 1, minutes: 5, valid: true };
  const price = (overrides: Partial<SettlementInput> = {}): SettlementInput => ({
    kind: "price",
    settleTime: WED_1600,
    now: WED_1600 + 60,
    twap: goodTwap,
    poolLiquidityUsd: 5_000_000,
    backupTwap: backupTwap,
    ...overrides,
  });
  const launch = (overrides: Partial<SettlementInput> = {}): SettlementInput =>
    price({ kind: "launch", launched: true, totalSupply: 1_000_000_000, ...overrides });

  it("waits until the settlement time", () => {
    expect(decideSettlement(price({ now: WED_1600 - 1 }))).toEqual({
      type: "retry",
      at: WED_1600,
      reason: "before-settle-time",
    });
  });

  it("resolves price ladders from a valid TWAP", () => {
    expect(decideSettlement(price())).toEqual({
      type: "resolve",
      value: 150.4,
      source: "twap",
      fallback: null,
      crossCheck: null,
    });
  });

  it("resolves launch ladders at TWAP × supply", () => {
    expect(decideSettlement(launch({ twap: { ...goodTwap, value: 0.25 } }))).toMatchObject({
      type: "resolve",
      value: 250_000_000,
    });
  });

  it("retries low coverage every 5 minutes for an hour (edge case 3)", () => {
    expect(decideSettlement(price({ twap: lowTwap, now: WED_1600 + 600 }))).toEqual({
      type: "retry",
      at: WED_1600 + 900,
      reason: "low-coverage",
    });
    expect(decideSettlement(price({ twap: null, now: WED_1600 + 3_599 }))).toMatchObject({
      type: "retry",
    });
  });

  it("falls back to the backup pool after an hour, then to manual review", () => {
    expect(decideSettlement(price({ twap: lowTwap, now: WED_1600 + 3_600 }))).toEqual({
      type: "resolve",
      value: 150.3,
      source: "backup-twap",
      fallback: "low-coverage",
      crossCheck: null,
    });
    expect(
      decideSettlement(price({ twap: lowTwap, backupTwap: null, now: WED_1600 + 3_600 })),
    ).toEqual({ type: "manual-review", reason: "no-price" });
    expect(
      decideSettlement(price({ twap: lowTwap, backupTwap: lowTwap, now: WED_1600 + 3_600 })),
    ).toEqual({ type: "manual-review", reason: "no-price" });
  });

  it("uses the backup pool when the reference pool is thin (edge case 4)", () => {
    expect(decideSettlement(price({ poolLiquidityUsd: 49_999 }))).toEqual({
      type: "resolve",
      value: 150.3,
      source: "backup-twap",
      fallback: "thin-pool",
      crossCheck: null,
    });
    expect(decideSettlement(price({ poolLiquidityUsd: 50_000 }))).toMatchObject({ source: "twap" });
    expect(decideSettlement(price({ poolLiquidityUsd: null }))).toMatchObject({
      fallback: "thin-pool",
    });
  });

  it("holds launch ladders to their own, lower floor of $10,000 (edge case 4, v3)", () => {
    expect(decideSettlement(launch({ poolLiquidityUsd: 10_000 }))).toMatchObject({
      source: "twap",
    });
    expect(decideSettlement(launch({ poolLiquidityUsd: 9_999 }))).toMatchObject({
      source: "backup-twap",
      fallback: "thin-pool",
    });
    expect(decideSettlement(price({ poolLiquidityUsd: 10_000 }))).toMatchObject({
      fallback: "thin-pool",
    });
  });

  it("retries a thin pool with no valid backup, then escalates", () => {
    const thin = { poolLiquidityUsd: 10, backupTwap: null };
    expect(decideSettlement(price(thin))).toMatchObject({ type: "retry", reason: "no-price" });
    expect(decideSettlement(price({ ...thin, now: WED_1600 + 3_600 }))).toEqual({
      type: "manual-review",
      reason: "no-price",
    });
  });

  it("resolves every rung NO when the token has not launched (edge cases 5 and 9)", () => {
    expect(decideSettlement(launch({ launched: false, twap: null }))).toEqual({
      type: "resolve-all-no",
      reason: "not-launched",
    });
    const { launched: _, ...unknownLaunch } = launch();
    expect(decideSettlement(unknownLaunch)).toMatchObject({ type: "resolve-all-no" });
  });

  it("escalates a launch ladder with no supply", () => {
    expect(decideSettlement(launch({ totalSupply: null }))).toEqual({
      type: "manual-review",
      reason: "no-supply",
    });
  });

  it("waits and re-checks when the cross-check differs by more than 0.5% (edge case 6)", () => {
    const off = { source: "pyth" as const, priceUsd: 152, isRecheck: false };
    expect(decideSettlement(price({ crossCheck: off }))).toEqual({
      type: "wait",
      at: WED_1600 + 60 + 600,
      reason: "cross-check",
    });
    expect(decideSettlement(price({ crossCheck: { ...off, isRecheck: true } }))).toEqual({
      type: "manual-review",
      reason: "cross-check-mismatch",
    });
  });

  it("accepts a cross-check within 0.5% and records it", () => {
    const close = { source: "pyth" as const, priceUsd: 150.4 * 1.005, isRecheck: false };
    const decision = decideSettlement(price({ crossCheck: close }));
    expect(decision).toMatchObject({ type: "resolve", crossCheck: { source: "pyth" } });
    if (decision.type === "resolve")
      expect(decision.crossCheck?.diff).toBeCloseTo(0.005 / 1.005, 9);
  });

  it("cross-checks the reference pool against the backup pool", () => {
    const backup = { source: "backup-twap" as const, priceUsd: 140, isRecheck: false };
    expect(decideSettlement(price({ crossCheck: backup }))).toMatchObject({ type: "wait" });
  });

  it("never cross-checks the backup pool against itself (edge case 12)", () => {
    const backup = { source: "backup-twap" as const, priceUsd: 140, isRecheck: true };
    expect(decideSettlement(price({ poolLiquidityUsd: 10, crossCheck: backup }))).toEqual({
      type: "resolve",
      value: 150.3,
      source: "backup-twap",
      fallback: "thin-pool",
      crossCheck: null,
    });
    const pyth = { source: "pyth" as const, priceUsd: 140, isRecheck: true };
    expect(decideSettlement(price({ poolLiquidityUsd: 10, crossCheck: pyth }))).toMatchObject({
      type: "manual-review",
      reason: "cross-check-mismatch",
    });
  });

  it("ignores cross-checks on launch ladders", () => {
    const off = { source: "pyth" as const, priceUsd: 1, isRecheck: true };
    expect(decideSettlement(launch({ crossCheck: off }))).toMatchObject({ type: "resolve" });
  });
});

describe("toUsdTwap", () => {
  const twap = (value: number | null, coverage = 1, valid = true): TwapResult => ({
    value,
    coverage,
    minutes: 30,
    valid,
  });

  it("multiplies a SOL-priced TWAP by SOL's USD TWAP and keeps the lower coverage", () => {
    expect(toUsdTwap(twap(0.0025, 0.9), twap(100, 0.6))).toEqual({
      value: 0.25,
      coverage: 0.6,
      minutes: 30,
      valid: true,
    });
  });

  it("is invalid when either side is invalid or the SOL price is missing", () => {
    expect(toUsdTwap(twap(0.0025), twap(100, 0.4, false)).valid).toBe(false);
    expect(toUsdTwap(twap(0.0025, 0.4, false), twap(100)).valid).toBe(false);
    expect(toUsdTwap(twap(0.0025), null)).toMatchObject({ value: null, valid: false });
    expect(toUsdTwap(twap(null, 0, false), twap(100))).toMatchObject({ value: null, valid: false });
  });
});
