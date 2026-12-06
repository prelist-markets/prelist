import { rungName } from "@prelist/chain";
import {
  allocateLiquidity,
  annualisedVolatility,
  launchSettlement,
  nextDailySettlement,
  nextWeeklySettlement,
  planLaunchLadder,
  planPriceLadder,
  RULES,
  referencePool,
  yearsFromSeconds,
} from "@prelist/core";
import {
  addRung,
  createLadder,
  escalateToReview,
  findLadder,
  getLadder,
  type Ladder,
  laddersBeingCreated,
  openLadder,
} from "@prelist/db";
import type { AssetConfig } from "../config";
import type { Deps } from "../ports";

/** A week of hourly closes for the volatility estimate. */
const VOLATILITY_HOURS = 168;
/**
 * The program needs end_ts > now + 300 when a rung is created; below this
 * margin the keeper stops creating rungs rather than race the clock.
 */
const CREATE_CUTOFF_SECONDS = 360;

export interface PlannedRung {
  strike: number;
  probability: number;
  initialPriceBps: number;
  /** USDC base units, as a string because JSON has no bigint. */
  liquidity: string;
}

export interface PriceLadderModel {
  method: "price-lognormal";
  spot: number;
  sigma: number;
  years: number;
  median: number;
  hourlyCloses: number;
  poolLiquidityUsd: number | null;
  plannedAt: string;
  rungs: PlannedRung[];
}

/** Where a launch ladder's median and spread came from (market rules 7), shown on its page. */
export interface LaunchModelBasis {
  /** Public sale FDV in USD when the median is set from it (section 7, overrides). */
  saleFdvUsd: number | null;
  /** How the spread was fitted, e.g. "stdev of ln(day-one / sale price), 17 MetaDAO launches". */
  spreadSource: string;
  comps: number;
  /** Each comp's day-one ÷ sale price, so anyone can refit the model. */
  compRatios?: { name: string; ratio: number }[] | undefined;
}

export interface LaunchLadderModel {
  method: "launch-lognormal";
  /** Announced launch time T0, unix seconds. */
  launchTime: number;
  /** Where T0 was announced. */
  launchSource: string;
  median: number;
  spread: number;
  basis: LaunchModelBasis;
  plannedAt: string;
  rungs: PlannedRung[];
}

export interface LaunchLadderInput {
  symbol: string;
  mint: string;
  launchTime: number;
  launchSource: string;
  median: number;
  spread: number;
  basis: LaunchModelBasis;
  budgetUsdc: number;
  title?: string | undefined;
}

/**
 * Plans a launch ladder (market rules 3.2, 5.2) from an announced launch time and a fitted
 * FDV distribution, stores the plan, then creates its rungs. Returns the ladder id. The
 * reference pool is chosen at settlement, so none is named here.
 */
export async function createLaunchLadder(deps: Deps, input: LaunchLadderInput): Promise<string> {
  const now = deps.now();
  const settleTime = launchSettlement(input.launchTime);
  // Eligibility (3.2): the launch time must already be public, and the ladder opens before it.
  if (input.launchTime <= now) throw new RangeError("the launch has already happened");
  if (settleTime - now < RULES.minLeadSeconds) {
    throw new RangeError(`settle time must be at least ${RULES.minLeadSeconds}s away`);
  }
  if (!(input.median > 0) || !(input.spread > 0)) throw new RangeError("invalid median or spread");

  const plan = planLaunchLadder({ median: input.median, spread: input.spread });
  const budget = BigInt(Math.round(input.budgetUsdc * 1e6));
  const liquidity = allocateLiquidity(
    plan.rungs.map((r) => r.strike),
    plan.median,
    budget,
  );
  const model: LaunchLadderModel = {
    method: "launch-lognormal",
    launchTime: input.launchTime,
    launchSource: input.launchSource,
    median: input.median,
    spread: input.spread,
    basis: input.basis,
    plannedAt: new Date(now * 1000).toISOString(),
    rungs: plan.rungs.map((r, i) => ({ ...r, liquidity: (liquidity[i] as bigint).toString() })),
  };

  const ladder = await createLadder(deps.db, {
    kind: "launch",
    title: input.title ?? `${input.symbol} launch`,
    assetSymbol: input.symbol,
    tokenMint: input.mint,
    referencePool: null,
    pythFeedId: null,
    settleTime: new Date(settleTime * 1000),
    ruleVersion: RULES.version,
    model: model as unknown as Record<string, unknown>,
  });
  deps.log.info("launch ladder planned", {
    ladderId: ladder.id,
    median: input.median,
    spread: input.spread,
    rungs: model.rungs.length,
  });
  await buildRungs(deps, ladder);
  return ladder.id;
}

/**
 * Plans a price ladder from live data (market rules 3.1, 5), stores the plan,
 * then creates its rungs on chain. Returns the ladder id.
 */
export async function createPriceLadder(
  deps: Deps,
  input: { asset: AssetConfig; settleTime: number; budgetUsdc: number; title?: string },
): Promise<string> {
  const { asset, settleTime } = input;
  const now = deps.now();
  if (settleTime % 60 !== 0) throw new RangeError("settle time must be a whole minute");
  if (settleTime - now < RULES.minLeadSeconds) {
    throw new RangeError(`settle time must be at least ${RULES.minLeadSeconds}s away`);
  }

  const pools = await deps.data.tokenPools(asset.mint);
  const pool = referencePool(pools, asset.mint, "price");
  if (!pool) throw new Error(`no trusted USD pool for ${asset.symbol}`);
  const spot = pool.baseToken === asset.mint ? pool.baseTokenPriceUsd : pool.quoteTokenPriceUsd;
  if (spot === null || !(spot > 0)) throw new Error(`no spot price for ${asset.symbol}`);

  const closes = await deps.data.hourlyCloses(pool.address, asset.mint, VOLATILITY_HOURS);
  const sigma = annualisedVolatility(closes);
  const years = yearsFromSeconds(settleTime - now);
  const plan = planPriceLadder({ spot, sigma, years });
  const budget = BigInt(Math.round(input.budgetUsdc * 1e6));
  const liquidity = allocateLiquidity(
    plan.rungs.map((r) => r.strike),
    plan.median,
    budget,
  );

  const model: PriceLadderModel = {
    method: "price-lognormal",
    spot,
    sigma,
    years,
    median: plan.median,
    hourlyCloses: closes.length,
    poolLiquidityUsd: pool.liquidityUsd,
    plannedAt: new Date(now * 1000).toISOString(),
    rungs: plan.rungs.map((r, i) => ({ ...r, liquidity: (liquidity[i] as bigint).toString() })),
  };

  const ladder = await createLadder(deps.db, {
    kind: "price",
    title: input.title ?? `${asset.symbol} at ${formatClose(settleTime)}`,
    assetSymbol: asset.symbol,
    tokenMint: asset.mint,
    referencePool: pool.address,
    pythFeedId: asset.pythFeedId,
    settleTime: new Date(settleTime * 1000),
    ruleVersion: RULES.version,
    model: model as unknown as Record<string, unknown>,
  });
  deps.log.info("ladder planned", { ladderId: ladder.id, spot, sigma, rungs: model.rungs.length });
  await buildRungs(deps, ladder);
  return ladder.id;
}

/**
 * Creates any planned rungs not yet on chain, then opens the ladder. Safe to
 * call again after a crash: existing rungs are skipped and market ids are
 * deterministic, so nothing is created twice.
 */
export async function buildRungs(deps: Deps, ladder: Ladder): Promise<void> {
  const model = ladder.model as unknown as { rungs: PlannedRung[] };
  // A launch rung's strike is an FDV, so its on-chain name says so.
  const subject = ladder.kind === "launch" ? `${ladder.assetSymbol} FDV` : ladder.assetSymbol;
  const settleTime = Math.floor(ladder.settleTime.getTime() / 1000);
  const stored = await getLadder(deps.db, ladder.id);
  const done = new Set(stored?.rungs.map((r) => r.index));

  for (const [index, planned] of model.rungs.entries()) {
    if (done.has(index)) continue;
    if (settleTime - deps.now() < CREATE_CUTOFF_SECONDS) {
      deps.log.warn("too close to the close to create more rungs", { ladderId: ladder.id, index });
      break;
    }
    const created = await deps.chain.createRung({
      ladderId: ladder.id,
      index,
      name: rungName({ subject, strikeUsd: planned.strike, settleTime }),
      endTs: settleTime,
      initialPriceBps: planned.initialPriceBps,
      liquidity: BigInt(planned.liquidity),
    });
    await addRung(deps.db, {
      ladderId: ladder.id,
      index,
      strikeUsd: planned.strike,
      initialPriceBps: planned.initialPriceBps,
      liquidityUsdc: BigInt(planned.liquidity),
      marketAddress: created.marketAddress,
      marketId: created.marketId,
      createSignature: created.signature,
    });
    done.add(index);
    deps.log.info("rung created", { ladderId: ladder.id, index, market: created.marketAddress });
  }

  if (done.size === 0) {
    // Nothing on chain, so nothing to settle; a person decides what to do with it.
    await escalateToReview(deps.db, ladder.id, "no rungs could be created before the close");
    return;
  }
  if (done.size < model.rungs.length && settleTime - deps.now() >= CREATE_CUTOFF_SECONDS) {
    return; // still time; the next run finishes the remaining rungs
  }
  // Rungs are independent markets, so a partial ladder still trades and settles.
  if (await openLadder(deps.db, ladder.id)) {
    deps.log.info("ladder open", { ladderId: ladder.id, rungs: done.size });
  }
}

/** Finishes ladders interrupted while their rungs were being created. */
export async function resumeCreating(deps: Deps): Promise<void> {
  for (const ladder of await laddersBeingCreated(deps.db)) {
    await buildRungs(deps, ladder);
  }
}

/**
 * Ensures each asset has a ladder for one close. There is one ladder per asset per close, so
 * the Friday daily close and the weekly close share a ladder (market rules 3.1).
 */
async function ensureLadders(
  deps: Deps,
  assets: readonly AssetConfig[],
  budgetUsdc: number,
  settleTime: number,
): Promise<void> {
  for (const asset of assets) {
    if (await findLadder(deps.db, asset.mint, new Date(settleTime * 1000))) continue;
    await createPriceLadder(deps, { asset, settleTime, budgetUsdc });
  }
}

/** A ladder for the next daily close, 16:00 UTC (market rules 3.1). */
export function ensureDailyLadders(
  deps: Deps,
  assets: readonly AssetConfig[],
  budgetUsdc: number,
): Promise<void> {
  return ensureLadders(deps, assets, budgetUsdc, nextDailySettlement(deps.now()));
}

/** A ladder for the next Friday close, open all week (market rules 3.1). */
export function ensureWeeklyLadders(
  deps: Deps,
  assets: readonly AssetConfig[],
  budgetUsdc: number,
): Promise<void> {
  return ensureLadders(deps, assets, budgetUsdc, nextWeeklySettlement(deps.now()));
}

function formatClose(settleTime: number): string {
  const d = new Date(settleTime * 1000);
  const date = d.toLocaleDateString("en-GB", {
    weekday: "short",
    day: "numeric",
    month: "short",
    timeZone: "UTC",
  });
  return `${date}, ${d.toISOString().slice(11, 16)} UTC`;
}
