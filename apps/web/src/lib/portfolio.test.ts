import { describe, expect, it } from "vitest";
import type { Outcome } from "./ladder";
import type { Portfolio, PositionView } from "./portfolio";
import { averageCosts, portfolioTotals, splitCost } from "./portfolio";

const position = (overrides: Partial<PositionView>): PositionView => ({
  rungIndex: 0,
  strike: 67.7,
  side: "YES",
  shares: 10,
  cost: 5,
  price: 0.6,
  value: 6,
  state: "open",
  ...overrides,
});

const portfolio = (positions: PositionView[], claimable = 0): Portfolio => ({
  owner: "me",
  at: 0,
  activity: [],
  ladders: [
    {
      ladder: {
        id: "l",
        kind: "price",
        title: "SOL",
        assetSymbol: "SOL",
        settleTime: "2026-12-04T05:53:00.000Z",
        status: "open",
        settlementValue: null,
      },
      positions,
      claimable,
    },
  ],
});

describe("portfolioTotals", () => {
  it("sums value and open P&L, counting won payouts as value", () => {
    const totals = portfolioTotals(
      portfolio(
        [
          position({}),
          position({ side: "NO", cost: 4, value: 3, price: 0.3 }),
          position({ state: "won", value: 12, shares: 12, price: null, cost: 7 }),
          position({ state: "lost", value: 0, price: null, cost: 9 }),
        ],
        12,
      ),
    );
    expect(totals.value).toBe(21);
    expect(totals.openCost).toBe(9);
    expect(totals.openPnl).toBe(0);
    expect(totals.claimable).toBe(12);
  });

  it("leaves P&L unknown when no open position has a cost", () => {
    const totals = portfolioTotals(portfolio([position({ cost: null })]));
    expect(totals.openPnl).toBeNull();
    expect(totals.value).toBe(6);
  });

  it("ignores positions waiting for settlement in value", () => {
    const totals = portfolioTotals(
      portfolio([position({ state: "closed", price: null, value: null })]),
    );
    expect(totals.value).toBe(0);
    expect(totals.openPnl).toBeNull();
  });
});

describe("averageCosts", () => {
  const fill = (
    kind: "buy" | "sell" | "claim",
    usdc: number,
    shares: number,
    side: Outcome = "YES",
  ) => ({
    ladderId: "l",
    rungIndex: 0,
    kind,
    side,
    usdc: BigInt(usdc),
    shares: BigInt(shares),
  });

  it("averages buys", () => {
    const costs = averageCosts([
      fill("buy", 10_000_000, 20_000_000),
      fill("buy", 30_000_000, 20_000_000),
    ]);
    expect(costs.get("l:0:YES")).toBe(1);
  });

  it("keeps the average after a partial sale", () => {
    const costs = averageCosts([
      fill("buy", 10_000_000, 20_000_000),
      fill("sell", 7_000_000, 5_000_000),
      fill("buy", 15_000_000, 15_000_000),
    ]);
    // 15 shares left at 0.50 (7.50) plus 15 at 1.00 (15.00): 22.50 over 30 shares.
    expect(costs.get("l:0:YES")).toBeCloseTo(0.75, 12);
  });

  it("drops a side sold out completely, and ignores claims", () => {
    const costs = averageCosts([
      fill("buy", 10_000_000, 20_000_000),
      fill("sell", 9_000_000, 20_000_000),
      fill("claim", 1_000_000, 1_000_000),
    ]);
    expect(costs.has("l:0:YES")).toBe(false);
  });

  it("never goes negative when selling shares bought elsewhere", () => {
    const costs = averageCosts([
      fill("buy", 5_000_000, 10_000_000),
      fill("sell", 30_000_000, 40_000_000),
    ]);
    expect(costs.has("l:0:YES")).toBe(false);
  });

  it("keeps sides apart", () => {
    const costs = averageCosts([
      fill("buy", 10_000_000, 20_000_000),
      fill("sell", 1_000_000, 5_000_000, "NO"),
    ]);
    expect(costs.get("l:0:YES")).toBe(0.5);
    expect(costs.has("l:0:NO")).toBe(false);
  });
});

describe("splitCost", () => {
  it("splits a range payment by what each pool received", () => {
    // 10 USDC paid; the pools received 3.92 and 5.88 after the 2% fee.
    expect(splitCost(10_000_000n, [3_920_000n, 5_880_000n])).toEqual([4_000_000n, 6_000_000n]);
  });

  it("gives the rounding remainder to the last leg", () => {
    const parts = splitCost(10n, [1n, 1n, 1n]);
    expect(parts).toEqual([3n, 3n, 4n]);
    expect(parts.reduce((a, b) => a + b, 0n)).toBe(10n);
  });

  it("keeps a single leg whole and splits evenly without inflows", () => {
    expect(splitCost(7n, [5n])).toEqual([7n]);
    expect(splitCost(7n, [0n, 0n])).toEqual([3n, 4n]);
    expect(splitCost(7n, [])).toEqual([]);
  });
});
