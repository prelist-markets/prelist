"use client";

import { impliedDistribution, type PriceRange } from "@prelist/core";
import { useQuery } from "@tanstack/react-query";
import Link from "next/link";
import { useState } from "react";
import { LiveForecast } from "@/components/charts/live-forecast";
import { SourceNote } from "@/components/layout/data-attribution";
import { buttonVariants } from "@/components/ui/button";
import { Notice } from "@/components/ui/notice";
import { Num } from "@/components/ui/num";
import { Panel } from "@/components/ui/panel";
import { Segmented } from "@/components/ui/segmented";
import { Stat, StatList } from "@/components/ui/stat";
import type { ForecastPoint } from "@/lib/forecast";
import { formatChance, formatTokenAmount } from "@/lib/format";
import {
  isTradable,
  type LadderView,
  type LiveResponse,
  type LiveState,
  ladderSubject,
  strikeFormat,
  type TradeSide,
} from "@/lib/ladder";
import { formatAge, formatCountdown, formatUtc, formatUtcClock, shortAddress } from "@/lib/time";
import { Distribution, rangeContains } from "./distribution";
import { RangePanel } from "./range-panel";
import { RungTable, type Selection } from "./rung-table";
import { StrikeFormatProvider } from "./strike-format";
import { TradePanel } from "./trade-panel";
import { useNow } from "./use-now";
import { YourPosition } from "./your-position";

const LIVE_REFRESH_MS = 5_000;

/** Starts on the rung closest to even odds, where a first trade is most informative. */
function defaultSelection(ladder: LadderView, live: LiveState): Selection | null {
  let best: Selection | null = null;
  let distance = Number.POSITIVE_INFINITY;
  for (const rung of live.rungs) {
    if (rung.yesPrice === null) continue;
    const d = Math.abs(rung.yesPrice - 0.5);
    if (d < distance) {
      distance = d;
      best = { rungIndex: rung.index, side: "yes" };
    }
  }
  return best ?? (ladder.rungs[0] ? { rungIndex: ladder.rungs[0].index, side: "yes" } : null);
}

function ClosedPanel({
  ladder,
  status,
  settlementValue,
  wins,
}: {
  ladder: LadderView;
  status: LadderView["status"];
  settlementValue: number | null;
  wins: { yes: number; no: number };
}) {
  if (status === "settled" && settlementValue !== null) {
    return (
      <Panel aria-label="Result" className="flex flex-col gap-4 p-5">
        <div className="flex flex-col gap-1">
          <p className="m-0 text-muted-foreground text-xs">Settled at</p>
          <Num value={settlementValue} className="text-[28px] leading-tight tracking-[-0.02em]">
            {strikeFormat(ladder.kind).value(settlementValue)}
          </Num>
        </div>
        <p className="m-0 text-sm">
          <span className="text-yes">{wins.yes} YES</span> ·{" "}
          <span className="text-no">{wins.no} NO</span>. Winning shares pay 1 USDC each; claim them
          under Your position or from Portfolio.
        </p>
        <div className="flex flex-wrap gap-2">
          <Link href={`/evidence/${ladder.id}`} className={buttonVariants({ variant: "outline" })}>
            View evidence
          </Link>
          <Link href="/portfolio" className={buttonVariants({ variant: "secondary" })}>
            Portfolio
          </Link>
        </div>
      </Panel>
    );
  }
  if (status === "review") {
    return (
      <Panel aria-label="Result" className="flex flex-col gap-3 p-5">
        <p className="m-0 font-semibold">Held for review</p>
        <p className="m-0 text-muted-foreground text-sm leading-relaxed">
          {ladder.reviewReason ??
            "The settlement checks didn't agree, so the rules hold this ladder for manual review."}{" "}
          The reasoning is published with the result.
        </p>
      </Panel>
    );
  }
  return (
    <Panel aria-label="Result" className="flex flex-col gap-3 p-5">
      <p className="m-0 font-semibold">Trading closed at {formatUtcClock(ladder.settleTime)}</p>
      <p className="m-0 text-muted-foreground text-sm leading-relaxed">
        {ladder.kind === "launch"
          ? "Settlement averages the deepest trusted pool's last 30 one-minute closes, multiplies by total supply, then resolves every rung on-chain."
          : "Settlement averages the five 1-minute closes before the close, checks them against a second source, then resolves every rung on-chain. It usually takes about a minute."}
      </p>
    </Panel>
  );
}

export function LadderLive({
  ladder,
  initial,
  history,
  serverNow,
}: {
  ladder: LadderView;
  initial: LiveState | null;
  history: ForecastPoint[];
  serverNow: number;
}) {
  const now = useNow(serverNow);
  const { data } = useQuery({
    queryKey: ["live", ladder.id],
    queryFn: async (): Promise<LiveResponse> => {
      const response = await fetch(`/api/ladders/${ladder.id}/live`, { cache: "no-store" });
      if (!response.ok) throw new Error("live state unavailable");
      return response.json();
    },
    initialData: initial
      ? { status: ladder.status, settlementValue: ladder.settlementValue, live: initial }
      : undefined,
    initialDataUpdatedAt: initial?.at,
    refetchInterval: (query) => (query.state.data?.status === "settled" ? false : LIVE_REFRESH_MS),
  });

  const live = data?.live ?? null;
  const status = data?.status ?? ladder.status;
  const settlementValue = data?.settlementValue ?? ladder.settlementValue;
  const view = { ...ladder, status };
  const tradable = isTradable(view, now) && live !== null;

  const [selection, setSelection] = useState<Selection | null>(null);
  // Fix the default once: recomputing it every refresh would jump rungs when a trade moves prices.
  if (!selection && live) setSelection(defaultSelection(ladder, live));
  const selectedRung = ladder.rungs.find((rung) => rung.index === selection?.rungIndex) ?? null;
  const selectedPrice =
    live?.rungs.find((rung) => rung.index === selection?.rungIndex)?.yesPrice ?? null;

  const prices = live?.rungs.map((rung) => rung.yesPrice) ?? [];
  const distribution =
    prices.length > 0 && prices.every((p) => p !== null)
      ? impliedDistribution(
          ladder.rungs.map((rung, i) => ({ strike: rung.strike, yesPrice: prices[i] as number })),
        )
      : null;
  const spot = live?.spot?.priceUsd ?? null;
  const likely =
    distribution?.ordered === true
      ? distribution.ranges.reduce((a, b) => (b.probability > a.probability ? b : a))
      : null;
  const liquidity = ladder.rungs.reduce((sum, rung) => sum + rung.liquidityUsdc, 0);
  const wins = {
    yes: live?.rungs.filter((r) => r.winner === "YES").length ?? 0,
    no: live?.rungs.filter((r) => r.winner === "NO").length ?? 0,
  };

  // A range bet: the rung indexes of its lower and upper strikes.
  const [mode, setMode] = useState<"rung" | "range">("rung");
  const [range, setRange] = useState<{ lower: number; upper: number } | null>(null);
  const rangeFor = (r: PriceRange) => {
    const lower = ladder.rungs.find((rung) => rung.strike === r.lower);
    const upper = ladder.rungs.find((rung) => rung.strike === r.upper);
    return lower && upper ? { lower: lower.index, upper: upper.index } : null;
  };
  // Default to the likeliest bounded range, else the two rungs around even odds.
  const defaultRange = () => {
    if (likely) {
      const found = rangeFor(likely);
      if (found) return found;
    }
    const at = ladder.rungs.findIndex((rung) => rung.index === selection?.rungIndex);
    const i = Math.min(Math.max(at, 0), ladder.rungs.length - 2);
    const lower = ladder.rungs[i];
    const upper = ladder.rungs[i + 1];
    return lower && upper ? { lower: lower.index, upper: upper.index } : null;
  };
  const activeRange = range ?? (mode === "range" ? defaultRange() : null);
  const yesPrices = new Map<number, number>(
    (live?.rungs ?? []).flatMap((r) => (r.yesPrice === null ? [] : [[r.index, r.yesPrice]])),
  );

  function pickRange(r: PriceRange) {
    const found = rangeFor(r);
    if (!found) return;
    setRange(found);
    setMode("range");
    document.getElementById("trade")?.scrollIntoView({ behavior: "smooth", block: "start" });
  }

  function select(next: Selection) {
    setSelection(next);
    setMode("rung");
    // On narrow screens the trade panel sits below the table.
    if (window.matchMedia("(max-width: 959px)").matches) {
      document.getElementById("trade")?.scrollIntoView({ behavior: "smooth", block: "start" });
    }
  }

  const fmt = strikeFormat(ladder.kind);
  const subject = ladderSubject(ladder);
  return (
    <StrikeFormatProvider kind={ladder.kind}>
      <section className="flex flex-col gap-3">
        <StatList>
          {spot !== null ? (
            <Stat label={`${ladder.assetSymbol} now`}>
              <Num value={spot}>{fmt.strike(spot)}</Num>
            </Stat>
          ) : null}
          {ladder.launch ? (
            <Stat label="Launches">{formatUtc(ladder.launch.launchTime).split(",")[0]}</Stat>
          ) : null}
          {ladder.launch?.saleFdvUsd ? (
            <Stat label="Sale FDV">{fmt.strike(ladder.launch.saleFdvUsd)}</Stat>
          ) : null}
          <Stat label={tradable ? "Trading closes in" : "Closed at"}>
            {tradable
              ? formatCountdown(Date.parse(ladder.settleTime) - now)
              : formatUtcClock(ladder.settleTime)}
          </Stat>
          {likely ? (
            <Stat label="Most likely range">
              {fmt.range(likely.lower, likely.upper)}
              <span className="text-muted-foreground">, {formatChance(likely.probability)}</span>
            </Stat>
          ) : null}
          <Stat label="Seed liquidity">{formatTokenAmount(liquidity, { priceUsd: 1 })} USDC</Stat>
        </StatList>
        {ladder.launch ? (
          <SourceNote>
            Starting odds from {ladder.launch.comps} past sales on{" "}
            <a href={ladder.launch.source} className="text-inherit" target="_blank" rel="noopener">
              {new URL(ladder.launch.source).hostname}
            </a>
            {ladder.launch.ratioRange
              ? `, which traded at ${ladder.launch.ratioRange[0].toFixed(1)}–${ladder.launch.ratioRange[1].toFixed(1)}× their sale price a day after launch`
              : ""}
            .
          </SourceNote>
        ) : null}
        {live?.spot && ladder.referencePool ? (
          <SourceNote>
            Spot from the reference pool{" "}
            <span className="num">{shortAddress(ladder.referencePool)}</span> ({ladder.assetSymbol}
            /USDC), updated {formatAge(now - Date.parse(live.spot.fetchedAt))}.
          </SourceNote>
        ) : null}
      </section>

      {history.length > 0 || tradable ? (
        <Panel aria-label="Forecast over time" className="px-4 py-4 sm:px-5">
          <LiveForecast ladder={ladder} history={history} tradable={tradable} height={240} />
        </Panel>
      ) : null}

      {!live ? (
        <Notice title="Live prices are unavailable right now">
          The page retries every few seconds. Strikes and rules below are unaffected.
        </Notice>
      ) : null}

      <div className="flex flex-wrap items-start gap-6">
        <RungTable
          asset={subject}
          rungs={ladder.rungs}
          live={live?.rungs ?? []}
          selection={selection}
          onSelect={select}
          tradable={tradable}
          spot={spot}
          settlementValue={status === "settled" ? settlementValue : null}
        />
        <div id="trade" className="flex min-w-0 flex-[1_1_340px] scroll-mt-4 flex-col gap-3">
          {tradable && ladder.rungs.length > 1 ? (
            <Segmented
              label="Bet on one rung or a range"
              value={mode}
              onValueChange={setMode}
              options={[
                { value: "rung", label: "One rung" },
                { value: "range", label: "Range" },
              ]}
              className="grid grid-cols-2 [&>button]:w-full"
            />
          ) : null}
          {tradable && mode === "range" && activeRange ? (
            <RangePanel
              ladderId={ladder.id}
              asset={subject}
              rungs={ladder.rungs}
              prices={yesPrices}
              lowerIndex={activeRange.lower}
              upperIndex={activeRange.upper}
              onChange={(lower, upper) => setRange({ lower, upper })}
            />
          ) : tradable && selectedRung && selectedPrice !== null && selection ? (
            <TradePanel
              ladderId={ladder.id}
              asset={subject}
              rung={selectedRung}
              yesPrice={selectedPrice}
              side={selection.side}
              onSideChange={(side: TradeSide) => setSelection({ ...selection, side })}
            />
          ) : (
            <ClosedPanel
              ladder={ladder}
              status={status}
              settlementValue={settlementValue}
              wins={wins}
            />
          )}
        </div>
      </div>

      <YourPosition ladderId={ladder.id} serverNow={serverNow} />

      {distribution?.ordered && tradable ? (
        <Panel aria-labelledby="dist-h" className="flex flex-col gap-4 p-5">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h2 id="dist-h" className="m-0 font-semibold text-base">
              Where the market expects {subject} to settle
            </h2>
            <p className="m-0 text-muted-foreground text-xs">
              Chance of each range, from neighbouring rung prices
            </p>
          </div>
          <Distribution
            ranges={distribution.ranges}
            spot={spot}
            fmt={fmt}
            onPick={pickRange}
            picked={
              mode === "range" && activeRange
                ? {
                    lower: ladder.rungs.find((r) => r.index === activeRange.lower)?.strike ?? null,
                    upper: ladder.rungs.find((r) => r.index === activeRange.upper)?.strike ?? null,
                  }
                : null
            }
          />
          <SourceNote>
            {spot !== null && likely && distribution.ranges.some((r) => rangeContains(r, spot))
              ? `The brighter bar holds ${ladder.assetSymbol}'s current price. Pick a middle bar to bet on that range. Rung odds from the pm-AMM; spot`
              : ladder.kind === "launch"
                ? "Pick a middle bar to bet on that range. Rung odds from the pm-AMM."
                : "Pick a middle bar to bet on that range. Rung odds from the pm-AMM; spot"}
          </SourceNote>
        </Panel>
      ) : distribution && !distribution.ordered && tradable ? (
        <Notice title="Rung prices are out of order">
          A higher strike is priced above a lower one, so no distribution is shown. The raw prices
          above are still tradable.
        </Notice>
      ) : null}
    </StrikeFormatProvider>
  );
}
