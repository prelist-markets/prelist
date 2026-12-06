import "server-only";
import { type MarketState, marginalYesPrice, readMarkets } from "@prelist/chain";
import { getPool } from "@prelist/data";
import { getLadder } from "@prelist/db";
import { PublicKey } from "@solana/web3.js";
import { z } from "zod";
import type { LadderView, LaunchInfo, LiveRung, LiveState } from "@/lib/ladder";
import { memo } from "./cache";
import { getChain, getData, getDb, keeperAuthority } from "./clients";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function settlementValue(settlement: Record<string, unknown> | null): number | null {
  const decision = settlement?.decision as { type?: string; value?: unknown } | undefined;
  return decision?.type === "resolve" && typeof decision.value === "number" ? decision.value : null;
}

/** Ladder and rungs from Postgres. Status changes slowly, so a few seconds of reuse is safe. */
export const getLadderView = memo(
  5_000,
  (id: string) => id,
  async (id: string): Promise<LadderView | null> => {
    if (!UUID.test(id)) return null;
    const ladder = await getLadder(getDb(), id);
    if (!ladder || ladder.status === "creating") return null;
    return {
      id: ladder.id,
      kind: ladder.kind,
      title: ladder.title,
      assetSymbol: ladder.assetSymbol,
      tokenMint: ladder.tokenMint,
      referencePool: ladder.referencePool,
      hasPythFeed: ladder.pythFeedId !== null,
      settleTime: ladder.settleTime.toISOString(),
      ruleVersion: ladder.ruleVersion,
      status: ladder.status,
      reviewReason: ladder.reviewReason,
      settlementValue: settlementValue(ladder.settlement ?? null),
      rungs: ladder.rungs
        .map((rung) => ({
          index: rung.index,
          strike: rung.strikeUsd,
          initialPrice: rung.initialPriceBps / 10_000,
          liquidityUsdc: Number(rung.liquidityUsdc) / 1e6,
          market: rung.marketAddress,
          outcome: rung.outcome,
          resolveSignature: rung.resolveSignature,
        }))
        .sort((a, b) => a.strike - b.strike),
      launch: ladder.kind === "launch" ? launchInfo(ladder.model) : null,
    };
  },
);

/** All of a ladder's markets in one batched RPC read, checked against the keeper authority. */
export const getMarkets = memo(
  3_000,
  (ladder: LadderView) => ladder.id,
  async (ladder: LadderView): Promise<(MarketState | null)[]> =>
    readMarkets(
      getChain(),
      ladder.rungs.map((rung) => new PublicKey(rung.market)),
      keeperAuthority(),
    ),
);

/** Last trade price of the ladder's asset on its reference pool. */
const getSpot = memo(
  15_000,
  (pool: string, mint: string) => `${pool}:${mint}`,
  async (pool: string, mint: string): Promise<LiveState["spot"]> => {
    const { value, source } = await getPool(getData(), pool);
    if (!value) return null;
    const price =
      value.baseToken === mint
        ? value.baseTokenPriceUsd
        : value.quoteToken === mint
          ? value.quoteTokenPriceUsd
          : null;
    return price === null ? null : { priceUsd: price, fetchedAt: source.fetchedAt };
  },
);

function liveRung(index: number, market: MarketState | null, now: number): LiveRung {
  if (!market) return { index, yesPrice: null, winner: null };
  if (market.resolved) return { index, yesPrice: null, winner: market.winner };
  // After the close the curve has no time left and the price is set by resolution.
  if (now / 1_000 >= market.endTs) return { index, yesPrice: null, winner: null };
  return { index, yesPrice: marginalYesPrice(market), winner: null };
}

export async function getLiveState(ladder: LadderView): Promise<LiveState> {
  const now = Date.now();
  const [markets, spot] = await Promise.all([
    getMarkets(ladder),
    // Spot is context, not needed to trade: a CoinGecko hiccup must not break the page.
    ladder.referencePool && ladder.status !== "settled"
      ? getSpot(ladder.referencePool, ladder.tokenMint).catch(() => null)
      : Promise.resolve(null),
  ]);
  return {
    at: now,
    rungs: ladder.rungs.map((rung, i) => liveRung(rung.index, markets[i] ?? null, now)),
    spot,
  };
}

/** The launch facts a launch ladder's model recorded when it opened (keeper LaunchLadderModel). */
function launchInfo(model: Record<string, unknown>): LaunchInfo | null {
  const parsed = launchModel.safeParse(model);
  if (!parsed.success) return null;
  const { launchTime, launchSource, median, spread, basis } = parsed.data;
  const ratios = (basis.compRatios ?? []).map((c) => c.ratio);
  return {
    launchTime: new Date(launchTime * 1000).toISOString(),
    source: launchSource,
    saleFdvUsd: basis.saleFdvUsd,
    median,
    spread,
    comps: basis.comps,
    ratioRange: ratios.length > 0 ? [Math.min(...ratios), Math.max(...ratios)] : null,
  };
}

const launchModel = z.object({
  launchTime: z.number(),
  launchSource: z.string(),
  median: z.number(),
  spread: z.number(),
  basis: z.object({
    saleFdvUsd: z.number().nullable(),
    comps: z.number(),
    compRatios: z.array(z.object({ name: z.string(), ratio: z.number() })).optional(),
  }),
});
