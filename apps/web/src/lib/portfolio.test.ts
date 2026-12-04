import { describe, expect, it } from "vitest";
import type { Portfolio, PositionView } from "./portfolio";
import { portfolioTotals } from "./portfolio";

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
