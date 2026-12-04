import "server-only";
import { marginalYesPrice } from "@prelist/chain";
import { impliedDistribution, type PriceRange } from "@prelist/core";
import { listLadders } from "@prelist/db";
import type { LadderStatus, LadderView } from "@/lib/ladder";
import { memo } from "./cache";
import { getDb } from "./clients";
import { getLadderView, getMarkets } from "./ladders";

const SETTLED_SHOWN = 8;

export interface LadderListItem {
  id: string;
  kind: LadderView["kind"];
  assetSymbol: string;
  settleTime: string;
  status: LadderStatus;
  rungCount: number;
  lowestStrike: number;
  highestStrike: number;
  liquidityUsdc: number;
  /** The likeliest price range from live odds; null when closed or the odds are out of order. */
  likely: PriceRange | null;
  settlementValue: number | null;
}

async function likelyRange(ladder: LadderView): Promise<PriceRange | null> {
  const now = Date.now() / 1_000;
  const markets = await getMarkets(ladder).catch(() => []);
  const quotes = ladder.rungs.map((rung, i) => {
    const market = markets[i];
    return market && !market.resolved && now < market.endTs
      ? { strike: rung.strike, yesPrice: marginalYesPrice(market) }
      : null;
  });
  if (quotes.length === 0 || quotes.some((quote) => quote === null)) return null;
  const distribution = impliedDistribution(quotes as NonNullable<(typeof quotes)[number]>[]);
  if (!distribution.ordered) return null;
  return distribution.ranges.reduce((a, b) => (b.probability > a.probability ? b : a));
}

function toItem(ladder: LadderView, likely: PriceRange | null): LadderListItem {
  const strikes = ladder.rungs.map((rung) => rung.strike);
  return {
    id: ladder.id,
    kind: ladder.kind,
    assetSymbol: ladder.assetSymbol,
    settleTime: ladder.settleTime,
    status: ladder.status,
    rungCount: ladder.rungs.length,
    lowestStrike: Math.min(...strikes),
    highestStrike: Math.max(...strikes),
    liquidityUsdc: ladder.rungs.reduce((sum, rung) => sum + rung.liquidityUsdc, 0),
    likely,
    settlementValue: ladder.settlementValue,
  };
}

/** Live ladders, soonest close first, and the latest settled ones, newest first. */
export const getLadderList = memo(
  5_000,
  () => "home",
  async (): Promise<{ live: LadderListItem[]; settled: LadderListItem[] }> => {
    const db = getDb();
    const [live, settled] = await Promise.all([
      listLadders(db, ["open", "settling", "review"]),
      listLadders(db, ["settled"]),
    ]);
    const views = async (ids: string[]) =>
      (await Promise.all(ids.map((id) => getLadderView(id)))).filter(
        (view): view is LadderView => view !== null && view.rungs.length > 0,
      );
    const [liveViews, settledViews] = await Promise.all([
      views(live.map((ladder) => ladder.id)),
      views(
        settled
          .slice(-SETTLED_SHOWN)
          .reverse()
          .map((ladder) => ladder.id),
      ),
    ]);
    return {
      live: await Promise.all(liveViews.map(async (view) => toItem(view, await likelyRange(view)))),
      settled: settledViews.map((view) => toItem(view, null)),
    };
  },
);
