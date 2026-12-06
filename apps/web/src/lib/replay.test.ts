import type { ReplayInputs, ReplayPool } from "@prelist/data";
import { describe, expect, it } from "vitest";
import recorded from "../data/replays.json";
import {
  calibration,
  type ReplayPoolResult,
  type ReplayResult,
  rankReplayPools,
  replayLadder,
  replayLaunch,
  summarizeReplays,
} from "./replay";

const USDC = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";
const SOL = "So11111111111111111111111111111111111111112";
const T = 1_700_064_000; // 2023-11-15 16:00 UTC
const WINDOW = 30 * 60;

/** A pool that traded every minute of the 30-minute window at `price`, except `skip` minutes. */
function pool(address: string, counter: string, price: number, skip = 0): ReplayPool {
  const candles: [number, number, number][] = [];
  for (let t = T - WINDOW; t < T; t += 60) {
    if ((t - (T - WINDOW)) / 60 >= 30 - skip) continue;
    candles.push([t, price, 10]);
  }
  return { address, name: address, dex: "orca", counterToken: counter, createdAt: null, candles };
}

function inputs(overrides: Partial<ReplayInputs> = {}): ReplayInputs {
  return {
    mint: "Mint111",
    symbol: "TKN",
    name: "Token",
    totalSupply: 1_000_000,
    firstTrades: [
      { pool: "a", hour: T - 30 * 3600 },
      { pool: "b", hour: T - 26 * 3600 },
    ],
    settleTime: T,
    pools: [pool("usdc", USDC, 2)],
    solPools: [],
    sources: [],
    recordedAt: "2026-12-05T00:00:00.000Z",
    ...overrides,
  };
}

const ranked = (overrides: Partial<ReplayPoolResult>): ReplayPoolResult => {
  const twap = { value: 1, coverage: 1, minutes: 30, valid: true };
  return {
    address: "p",
    name: "p",
    dex: null,
    counterToken: USDC,
    twap,
    usd: twap,
    volume: 0,
    ...overrides,
  };
};

describe("rankReplayPools", () => {
  it("prefers coverage, then stablecoin pools, then volume", () => {
    const order = rankReplayPools([
      ranked({ address: "sol-full", counterToken: SOL, volume: 99 }),
      ranked({ address: "usdc-half", twap: { value: 1, coverage: 0.5, minutes: 30, valid: true } }),
      ranked({ address: "usdc-full-small", volume: 1 }),
      ranked({ address: "usdc-full-big", volume: 5 }),
    ]).map((p) => p.address);
    expect(order).toEqual(["usdc-full-big", "usdc-full-small", "sol-full", "usdc-half"]);
  });
});

describe("replayLaunch", () => {
  it("settles from the busiest pool: FDV is TWAP times supply", () => {
    const result = replayLaunch(
      inputs({ pools: [pool("thin", USDC, 3, 20), pool("busy", USDC, 2)] }),
    );
    expect(result.status).toBe("settled");
    expect(result.reference?.address).toBe("busy");
    expect(result.priceUsd).toBe(2);
    expect(result.fdv).toBe(2_000_000);
    expect(result.launchTime).toBe(T - 30 * 3600);
    expect(result.windowStart).toBe(T - WINDOW);
  });

  it("converts a SOL-quoted price with SOL's own pool over the same window", () => {
    const result = replayLaunch(
      inputs({ pools: [pool("sol-pair", SOL, 0.01)], solPools: [pool("sol-usdc", USDC, 150)] }),
    );
    expect(result.priceUsd).toBeCloseTo(1.5, 12);
    expect(result.solPool).toBe("sol-usdc");
  });

  it("stops when only a SOL price exists and SOL had no minute history", () => {
    const result = replayLaunch(inputs({ pools: [pool("sol-pair", SOL, 0.01)], solPools: [] }));
    expect(result.status).toBe("no-sol-price");
    expect(result.fdv).toBeNull();
  });

  it("stops below 50% coverage instead of guessing", () => {
    const result = replayLaunch(inputs({ pools: [pool("thin", USDC, 2, 16)] }));
    expect(result.status).toBe("no-price");
    expect(result.reference).toBeNull();
  });

  it("needs a supply for an FDV", () => {
    expect(replayLaunch(inputs({ totalSupply: null })).status).toBe("no-supply");
  });
});

describe("replayLadder", () => {
  const settled = (mint: string, launchTime: number, fdv: number | null): ReplayResult => ({
    ...replayLaunch(inputs({ mint })),
    launchTime,
    settleTime: launchTime + 26 * 3600,
    fdv,
  });

  it("uses only launches that had settled before the target launched", () => {
    const day = 86_400;
    const a = settled("a", 0, 1e8);
    const b = settled("b", 10 * day, 1e9);
    const c = settled("c", 20 * day, 4e8);
    const late = settled("late", 40 * day, 5e10);
    const ladder = replayLadder(c, [a, b, c, late]);
    expect(ladder?.comps.map((x) => x.symbol)).toHaveLength(2);
    expect(ladder?.median).toBeCloseTo(Math.sqrt(1e8 * 1e9), 0);
    expect(ladder?.rungs.every((r) => r.outcome === (r.strike < 4e8 ? "YES" : "NO"))).toBe(true);
    expect(replayLadder(b, [a, b, c, late])).toBeNull();
  });
});

describe("recorded launches", () => {
  // Pins the engine to the committed record, so a rule change shows up as a reviewed diff.
  const summary = summarizeReplays(recorded as unknown as ReplayInputs[]);
  const bySymbol = new Map(summary.results.map((r) => [r.symbol, r]));

  it("settles the launches with enough minute history", () => {
    const settled = summary.results.filter((r) => r.status === "settled").map((r) => r.symbol);
    expect(settled).toEqual(["JTO", "TNSR", "DRIFT", "ME", "TRUMP", "LAYER", "2Z", "MET"]);
    expect(bySymbol.get("KMNO")?.status).toBe("no-sol-price");
    expect(bySymbol.get("JUP")?.status).toBe("no-price");
  });

  it("orders launches in time and scores every resolved rung", () => {
    const times = summary.results.map((r) => r.launchTime);
    expect(times).toEqual([...times].sort((a, b) => a - b));
    expect(summary.rungCount).toBe(36);
    expect(summary.brier).toBeGreaterThan(0);
    expect(summary.brier).toBeLessThan(0.25);
  });
});

describe("calibration", () => {
  it("bins forecasts and compares the mean forecast with the share that resolved YES", () => {
    const bins = calibration(
      [
        { probability: 0.1, outcome: false },
        { probability: 0.15, outcome: true },
        { probability: 0.9, outcome: true },
        { probability: 1, outcome: true },
      ],
      5,
    );
    expect(bins).toHaveLength(5);
    expect(bins[0]).toMatchObject({ from: 0, to: 0.2, count: 2, observed: 0.5 });
    expect(bins[0]?.forecast).toBeCloseTo(0.125);
    expect(bins[2]).toMatchObject({ count: 0, forecast: null, observed: null });
    // The top bin keeps a forecast of exactly 1.
    expect(bins[4]).toMatchObject({ count: 2, observed: 1 });
  });

  it("counts every recorded replay rung once", () => {
    const summary = summarizeReplays(recorded as unknown as ReplayInputs[]);
    expect(summary.calibration.reduce((sum, bin) => sum + bin.count, 0)).toBe(summary.rungCount);
  });
});
