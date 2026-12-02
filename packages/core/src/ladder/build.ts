import { launchLadderProbability, priceLadderProbability, toInitialPriceBps } from "./odds";
import { launchLadderStrikes, priceLadderStrikes } from "./strikes";

export interface LadderRung {
  strike: number;
  probability: number;
  initialPriceBps: number;
}

export interface LadderPlan {
  /** Median of the model distribution, used for liquidity weighting. */
  median: number;
  rungs: LadderRung[];
}

/** Strikes and starting odds for a price ladder. */
export function planPriceLadder(input: { spot: number; sigma: number; years: number }): LadderPlan {
  const { spot, sigma, years } = input;
  const strikes = priceLadderStrikes(spot, sigma, years);
  return {
    median: spot * Math.exp((-sigma * sigma * years) / 2),
    rungs: strikes.map((strike) => {
      const probability = priceLadderProbability(spot, strike, sigma, years);
      return { strike, probability, initialPriceBps: toInitialPriceBps(probability) };
    }),
  };
}

/** Strikes and starting odds for a launch ladder. */
export function planLaunchLadder(input: { median: number; spread: number }): LadderPlan {
  const { median, spread } = input;
  const strikes = launchLadderStrikes(median, spread);
  return {
    median,
    rungs: strikes.map((strike) => {
      const probability = launchLadderProbability(median, spread, strike);
      return { strike, probability, initialPriceBps: toInitialPriceBps(probability) };
    }),
  };
}
