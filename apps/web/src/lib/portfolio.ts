// Portfolio shapes shared by the server routes and the browser. Plain JSON, amounts in USDC.

import type { LadderStatus, Outcome } from "./ladder";

/**
 * open: trading, marked at the current price
 * closed: trading has stopped and the rung isn't resolved yet
 * review: the ladder's settlement went to manual review
 * won / lost: the rung resolved; winning shares redeem for 1 USDC each
 */
export type PositionState = "open" | "closed" | "review" | "won" | "lost";

export interface PositionView {
  rungIndex: number;
  strike: number;
  side: Outcome;
  shares: number;
  /** USDC paid through Prelist for these shares; null when they were bought elsewhere. */
  cost: number | null;
  /** This side's current price, 0–1, while trading; null otherwise. */
  price: number | null;
  /** Shares × price while open, the payout once won, 0 once lost, null while waiting. */
  value: number | null;
  state: PositionState;
}

export interface LadderSummary {
  id: string;
  /** Launch ladders' strikes are FDVs. */
  kind: "price" | "launch";
  title: string;
  assetSymbol: string;
  settleTime: string;
  status: LadderStatus;
  settlementValue: number | null;
}

export interface LadderPositions {
  ladder: LadderSummary;
  /** In ascending strike order, YES before NO on the same rung. */
  positions: PositionView[];
  /** USDC the wallet can claim now on this ladder's resolved rungs. */
  claimable: number;
}

export interface ActivityItem {
  signature: string;
  at: string;
  kind: "buy" | "sell" | "claim";
  ladderId: string;
  ladderKind: "price" | "launch";
  title: string;
  strike: number | null;
  side: Outcome;
  usdc: number;
  shares: number;
}

export interface Portfolio {
  owner: string;
  /** Server time of the read, unix ms. */
  at: number;
  /** Ladders with a position, soonest settlement first. */
  ladders: LadderPositions[];
  /** Newest first. */
  activity: ActivityItem[];
}

export interface ClaimTransactions {
  /** v0 transactions, base64, each still needing the trader's signature. */
  transactions: string[];
  sponsored: boolean;
  blockhash: string;
  lastValidBlockHeight: number;
  /** USDC the transactions pay out together. */
  payout: number;
}

export interface PortfolioTotals {
  /** Marked value of positions still open or won and unclaimed. */
  value: number;
  /** What open positions cost, where known. */
  openCost: number;
  /** Value minus cost on open positions with a known cost; null when none have one. */
  openPnl: number | null;
  claimable: number;
}

export function portfolioTotals(portfolio: Portfolio): PortfolioTotals {
  let value = 0;
  let openCost = 0;
  let openPnl: number | null = null;
  let claimable = 0;
  for (const { positions, claimable: ladderClaimable } of portfolio.ladders) {
    claimable += ladderClaimable;
    for (const position of positions) {
      if (position.state === "lost") continue;
      value += position.value ?? 0;
      if (position.state === "open" && position.cost !== null && position.value !== null) {
        openCost += position.cost;
        openPnl = (openPnl ?? 0) + position.value - position.cost;
      }
    }
  }
  return { value, openCost, openPnl, claimable };
}

interface CostFill {
  ladderId: string;
  rungIndex: number;
  kind: "buy" | "sell" | "claim";
  side: Outcome;
  usdc: bigint;
  shares: bigint;
}

/**
 * Average USDC paid per share still held, for each ladder:rung:side, from trades made through
 * Prelist in time order. A sale removes shares at the running average, so it leaves the average
 * unchanged; claims happen after trading and don't affect it.
 */
export function averageCosts(fills: readonly CostFill[]): Map<string, number> {
  const totals = new Map<string, { usdc: bigint; shares: bigint }>();
  for (const fill of fills) {
    if (fill.kind === "claim") continue;
    const key = `${fill.ladderId}:${fill.rungIndex}:${fill.side}`;
    const total = totals.get(key) ?? { usdc: 0n, shares: 0n };
    if (fill.kind === "buy") {
      total.usdc += fill.usdc;
      total.shares += fill.shares;
    } else if (total.shares > 0n) {
      // Shares bought elsewhere and sold here have no recorded cost: never go below zero.
      const sold = fill.shares < total.shares ? fill.shares : total.shares;
      total.usdc -= (total.usdc * sold) / total.shares;
      total.shares -= sold;
    }
    totals.set(key, total);
  }
  const averages = new Map<string, number>();
  for (const [key, { usdc, shares }] of totals) {
    if (shares > 0n) averages.set(key, Number(usdc) / Number(shares));
  }
  return averages;
}

/**
 * Splits one payment across legs in proportion to what each leg's pool received, in raw units.
 * The last leg takes the rounding remainder, so the parts always sum to the total.
 */
export function splitCost(total: bigint, weights: readonly bigint[]): bigint[] {
  const sum = weights.reduce((a, b) => a + (b > 0n ? b : 0n), 0n);
  if (weights.length === 0) return [];
  if (sum === 0n) {
    // No vault inflow to go by: split evenly.
    const each = total / BigInt(weights.length);
    return weights.map((_, i) => (i === weights.length - 1 ? total - each * BigInt(i) : each));
  }
  let given = 0n;
  return weights.map((weight, i) => {
    if (i === weights.length - 1) return total - given;
    const part = (total * (weight > 0n ? weight : 0n)) / sum;
    given += part;
    return part;
  });
}
