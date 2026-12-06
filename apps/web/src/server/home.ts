import "server-only";
import { impliedDistribution, type PriceRange } from "@prelist/core";
import { listLadders } from "@prelist/db";
import { type ForecastBand, forecastBand } from "@/lib/forecast";
import type { LadderStatus, LadderView, LaunchInfo, Outcome } from "@/lib/ladder";
import { memo } from "./cache";
import { getDb } from "./clients";
import { getEvidenceView, windowMinutes, windowRows } from "./evidence";
import { getLadderView, getLiveState } from "./ladders";

const SETTLED_SHOWN = 8;

export interface ListRung {
  /** The rung's on-chain index, which live prices are keyed by. */
  index: number;
  strike: number;
  /** Live YES price; null once trading has closed. */
  yesPrice: number | null;
  outcome: Outcome | null;
}

export interface LadderListItem {
  id: string;
  kind: LadderView["kind"];
  assetSymbol: string;
  settleTime: string;
  status: LadderStatus;
  /** Ascending by strike. */
  rungs: ListRung[];
  lowestStrike: number;
  highestStrike: number;
  liquidityUsdc: number;
  /** Live chance of each price range (market rules 6.1); null when closed or out of order. */
  distribution: PriceRange[] | null;
  /** Live odds exist but a higher strike trades above a lower one, so no distribution. */
  outOfOrder: boolean;
  /** The likeliest range, when the odds are in order. */
  likely: PriceRange | null;
  /** The market's median and middle 50%, as on the forecast chart; null when out of order. */
  forecast: ForecastBand | null;
  spot: number | null;
  settlementValue: number | null;
  launch: LaunchInfo | null;
}

function toItem(
  ladder: LadderView,
  prices: (number | null)[],
  spot: number | null,
): LadderListItem {
  const strikes = ladder.rungs.map((rung) => rung.strike);
  const rungs = ladder.rungs.map((rung, i) => ({
    index: rung.index,
    strike: rung.strike,
    yesPrice: prices[i] ?? null,
    outcome: rung.outcome,
  }));
  const quotes = rungs.flatMap((rung) =>
    rung.yesPrice === null ? [] : [{ strike: rung.strike, yesPrice: rung.yesPrice }],
  );
  const implied =
    quotes.length > 0 && quotes.length === rungs.length ? impliedDistribution(quotes) : null;
  const distribution = implied?.ordered ? implied.ranges : null;
  const likely = distribution
    ? distribution.reduce((a, b) => (b.probability > a.probability ? b : a))
    : null;
  const forecast =
    quotes.length === rungs.length && quotes.length > 1
      ? forecastBand(
          quotes.map((q) => q.strike),
          quotes.map((q) => q.yesPrice),
          ladder.kind === "launch" ? "log" : "linear",
        )
      : null;
  return {
    id: ladder.id,
    kind: ladder.kind,
    assetSymbol: ladder.assetSymbol,
    settleTime: ladder.settleTime,
    status: ladder.status,
    rungs,
    lowestStrike: Math.min(...strikes),
    highestStrike: Math.max(...strikes),
    liquidityUsdc: ladder.rungs.reduce((sum, rung) => sum + rung.liquidityUsdc, 0),
    distribution,
    outOfOrder: implied !== null && !implied.ordered,
    likely,
    forecast,
    spot,
    settlementValue: ladder.settlementValue,
    launch: ladder.launch,
  };
}

async function liveItem(ladder: LadderView): Promise<LadderListItem> {
  // A failed chain read still lists the ladder, just without odds.
  const live = await getLiveState(ladder).catch(() => null);
  return toItem(
    ladder,
    ladder.rungs.map((_, i) => live?.rungs[i]?.yesPrice ?? null),
    live?.spot?.priceUsd ?? null,
  );
}

export interface LadderList {
  live: LadderListItem[];
  settled: LadderListItem[];
  /** All settled ladders, not just those shown. */
  settledTotal: number;
}

/** Live ladders, soonest close first, and the latest settled ones, newest first. */
export const getLadderList = memo(
  5_000,
  () => "home",
  async (): Promise<LadderList> => {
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
      live: await Promise.all(liveViews.map(liveItem)),
      settled: settledViews.map((view) => toItem(view, [], null)),
      settledTotal: settled.length,
    };
  },
);

export interface SettlementSummary {
  ladderId: string;
  assetSymbol: string;
  settleTime: string;
  value: number;
  windowMinutes: number | null;
  /** Minutes in the window with a trade on the reference pool, e.g. 5 of 5. */
  minutesWithTrades: number;
  /** Gap to Pyth, percent; null when no Pyth cross-check ran. */
  pythGapPct: number | null;
  yesCount: number;
  noCount: number;
}

/** The latest settlement, summarised from its published evidence. */
export async function latestSettlement(list: LadderList): Promise<SettlementSummary | null> {
  const ladder = list.settled[0];
  if (!ladder || ladder.settlementValue === null) return null;
  const evidence = await getEvidenceView(ladder.id).catch(() => null);
  const minutes = windowMinutes(evidence?.record.value?.method ?? "");
  const rows = evidence && minutes ? windowRows(evidence.record, minutes) : [];
  return {
    ladderId: ladder.id,
    assetSymbol: ladder.assetSymbol,
    settleTime: ladder.settleTime,
    value: ladder.settlementValue,
    windowMinutes: minutes,
    minutesWithTrades: rows.filter((row) => row.reference !== null).length,
    pythGapPct: evidence?.record.checks.crossCheckDiffPct ?? null,
    yesCount: ladder.rungs.filter((rung) => rung.outcome === "YES").length,
    noCount: ladder.rungs.filter((rung) => rung.outcome === "NO").length,
  };
}
