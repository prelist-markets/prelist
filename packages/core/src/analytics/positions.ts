import { resolveRung } from "../settlement/resolve";

export type Side = "YES" | "NO";

/** Rung indices refer to a ladder's strikes in ascending order. */
export type Position =
  | { kind: "above"; rung: number }
  | { kind: "below"; rung: number }
  | { kind: "range"; lower: number; upper: number };

export interface Leg {
  rung: number;
  side: Side;
}

/** The rung tokens that make up a position (market rules 6.2). */
export function positionLegs(position: Position): Leg[] {
  switch (position.kind) {
    case "above":
      return [{ rung: position.rung, side: "YES" }];
    case "below":
      return [{ rung: position.rung, side: "NO" }];
    case "range":
      if (!(position.lower < position.upper)) {
        throw new RangeError("a range needs its lower rung below its upper rung");
      }
      return [
        { rung: position.lower, side: "YES" },
        { rung: position.upper, side: "NO" },
      ];
  }
}

/** Cost of one unit before fees and slippage, from marginal YES prices. */
export function positionCost(position: Position, yesPrices: readonly number[]): number {
  return positionLegs(position).reduce((sum, leg) => {
    const price = yesPrices[leg.rung];
    if (price === undefined) throw new RangeError(`no price for rung ${leg.rung}`);
    return sum + (leg.side === "YES" ? price : 1 - price);
  }, 0);
}

/** USDC paid per unit at settlement value V. */
export function positionPayout(
  position: Position,
  strikes: readonly number[],
  value: number,
): number {
  return positionLegs(position).reduce((sum, leg) => {
    const strike = strikes[leg.rung];
    if (strike === undefined) throw new RangeError(`no strike for rung ${leg.rung}`);
    return sum + (resolveRung(strike, value) === leg.side ? 1 : 0);
  }, 0);
}
