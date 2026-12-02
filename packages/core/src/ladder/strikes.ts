import { phiInverse } from "../math/normal";
import {
  niceFloor,
  niceStepDown,
  roundSignificant,
  roundToNiceMantissa,
  roundToTick,
} from "../math/round";
import { RULES } from "../rules";

const MAX_TICK_STEPS = 64;

/** Price ladder strikes around spot (market rules 5.1). */
export function priceLadderStrikes(spot: number, sigma: number, years: number): number[] {
  if (!(spot > 0 && sigma > 0 && years > 0)) {
    throw new RangeError("spot, sigma and years must be positive");
  }
  const sd = sigma * Math.sqrt(years);
  const raw = RULES.priceLadder.zScores.map((z) => spot * Math.exp(z * sd));
  const span = (raw[raw.length - 1] as number) - (raw[0] as number);

  let tick = niceFloor(span / RULES.priceLadder.tickDivisor);
  for (let step = 0; step < MAX_TICK_STEPS; step++) {
    const strikes = uniqueAscending(raw.map((k) => roundToTick(k, tick)));
    if (strikes.length >= RULES.minStrikes) return strikes;
    tick = niceStepDown(tick);
  }
  throw new RangeError("could not build distinct price strikes");
}

/**
 * Launch ladder strikes at fixed quantiles of a log-normal FDV (market rules 5.2).
 * Rounds to nice values, then to 2 and 3 significant figures if too few remain.
 */
export function launchLadderStrikes(median: number, spread: number): number[] {
  if (!(median > 0 && spread > 0)) throw new RangeError("median and spread must be positive");
  const raw = RULES.launchLadder.quantiles.map((q) => median * Math.exp(spread * phiInverse(q)));

  const rounders = [
    roundToNiceMantissa,
    (v: number) => roundSignificant(v, 2),
    (v: number) => roundSignificant(v, 3),
  ];
  for (const round of rounders) {
    const strikes = uniqueAscending(raw.map(round));
    if (strikes.length >= RULES.minStrikes) return strikes;
  }
  throw new RangeError("spread is too narrow to build distinct launch strikes");
}

function uniqueAscending(values: number[]): number[] {
  return [...new Set(values.filter((v) => v > 0))].sort((a, b) => a - b);
}
