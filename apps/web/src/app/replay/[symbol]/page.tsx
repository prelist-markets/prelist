import { RULES } from "@prelist/core";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { WindowChart } from "@/components/charts/window-chart";
import { SourceNote } from "@/components/layout/data-attribution";
import { PageShell } from "@/components/layout/page-shell";
import { Num } from "@/components/ui/num";
import { OutcomeTag } from "@/components/ui/outcome";
import { Panel, PanelHeader } from "@/components/ui/panel";
import { Stat, StatList } from "@/components/ui/stat";
import {
  formatOdds,
  formatSettlementValue,
  formatStrike,
  formatTokenAmount,
  plainDecimal,
} from "@/lib/format";
import { STATUS_LABELS } from "@/lib/replay";
import { formatUtcClock, formatUtcDated, shortAddress } from "@/lib/time";
import { cn } from "@/lib/utils";
import { getReplay, getReplays, replaySlug } from "@/server/replay";

const RECORD_URL =
  "https://github.com/prelist-markets/prelist/blob/main/apps/web/src/data/replays.json";
const SOL = RULES.trustedQuotes.sol;
const QUOTES: Record<string, string> = {
  [RULES.trustedQuotes.usd[0]]: "USDC",
  [RULES.trustedQuotes.usd[1]]: "USDT",
  [SOL]: "SOL",
};

export function generateStaticParams() {
  return getReplays().results.map((r) => ({ symbol: replaySlug(r.symbol) }));
}

export async function generateMetadata({
  params,
}: PageProps<"/replay/[symbol]">): Promise<Metadata> {
  const { symbol } = await params;
  const replay = getReplay(symbol);
  return {
    title: replay ? `${replay.result.symbol} launch replay` : "Launch replay",
    description: "A past Solana launch run through Prelist's launch settlement engine.",
  };
}

function iso(seconds: number): string {
  return new Date(seconds * 1000).toISOString();
}

function poolLink(pool: string): string {
  return `https://www.geckoterminal.com/solana/pools/${pool}`;
}

/** A close in its pool's own quote: dollars for stablecoin pools, SOL for SOL pools. */
function quotePrice(value: number | null, quote: string): string {
  if (value === null) return "—";
  return quote === "SOL"
    ? `${plainDecimal(Number(value.toPrecision(6)))} SOL`
    : formatSettlementValue(value);
}

interface WindowRow {
  time: number;
  close: number | null;
  /** True when no trade happened that minute and the earlier close carries forward. */
  carried: boolean;
}

/** The window's minute grid with carry-forward, as market rules 4.1 step 2 reads it. */
function windowRows(candles: [number, number, number][], start: number, end: number) {
  const closes = new Map(candles.map(([time, close]) => [time, close]));
  const lookback = start - RULES.settlement.lookbackSeconds;
  let last: number | null = null;
  for (const [time, close] of candles) if (time >= lookback && time < start) last = close;
  const rows: WindowRow[] = [];
  for (let time = start; time < end; time += 60) {
    const close = closes.get(time);
    if (close !== undefined) last = close;
    rows.push({ time, close: close ?? last, carried: close === undefined });
  }
  return rows;
}

export default async function ReplayPage({ params }: PageProps<"/replay/[symbol]">) {
  const { symbol } = await params;
  const replay = getReplay(symbol);
  if (!replay) notFound();
  const { result, record, ladder } = replay;
  const settled = result.status === "settled";
  const shown = result.reference ?? result.pools[0] ?? null;
  const shownRecord = shown ? record.pools.find((p) => p.address === shown.address) : undefined;
  const quote = shown ? (QUOTES[shown.counterToken] ?? shortAddress(shown.counterToken)) : "";
  const rows = shownRecord
    ? windowRows(shownRecord.candles, result.windowStart, result.settleTime)
    : [];
  const traded = rows.filter((row) => !row.carried).length;
  const minutes = RULES.launchLadder.twapWindowSeconds / 60;

  return (
    <PageShell>
      <section className="flex flex-col gap-4">
        <nav aria-label="Breadcrumb" className="flex gap-2 text-muted-foreground text-sm">
          <Link href="/replay" className="text-inherit">
            Launch replays
          </Link>
          <span aria-hidden>/</span>
          <span>{result.symbol}</span>
        </nav>
        <h1 className="m-0 text-balance font-semibold text-[28px] leading-tight tracking-[-0.025em] sm:text-[34px]">
          {settled ? (
            <>
              {result.symbol}'s day-one FDV:{" "}
              <Num value={result.fdv}>{formatStrike(result.fdv, "fdv")}</Num>
            </>
          ) : (
            `${result.symbol} would be held for review`
          )}
        </h1>
        <p className="m-0 max-w-[760px] text-muted-foreground text-sm leading-relaxed">
          {result.name}. First trade {formatUtcDated(iso(result.launchTime))}; settlement{" "}
          {formatUtcDated(iso(result.settleTime))}, the day after launch (rules 3.2). A replay, not
          a market: nothing traded.
        </p>
      </section>

      <StatList aria-label="Settlement inputs">
        <Stat label="30-minute TWAP">
          <Num value={result.priceUsd}>{formatSettlementValue(result.priceUsd)}</Num>
        </Stat>
        <Stat label="Coverage">
          {shown ? <Num value={traded}>{`${traded} of ${minutes} min`}</Num> : "—"}
        </Stat>
        <Stat label="Total supply">
          <Num value={result.totalSupply}>
            {formatTokenAmount(result.totalSupply, { context: "compact" })}
          </Num>
        </Stat>
        <Stat label="Outcome">
          <span className="text-[17px]">{STATUS_LABELS[result.status]}</span>
        </Stat>
      </StatList>

      {!settled ? (
        <Panel className="p-5 text-sm leading-relaxed">
          {result.status === "no-sol-price" ? (
            <p className="m-0">
              {result.symbol} traded mostly against SOL at the time, and none of SOL's USDC pools
              has minute history that far back on CoinGecko, so there is no recomputable SOL price
              to convert with. The rules never fall back to an opaque aggregated price: a live
              ladder would be held for manual review here.
            </p>
          ) : (
            <p className="m-0">
              No trusted pool traded in at least half of the window's {minutes} minutes, so the TWAP
              isn't valid (rules 4.1). A live ladder would retry for an hour and then go to manual
              review rather than settle on thin trading.
            </p>
          )}
        </Panel>
      ) : null}

      <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
        <Panel aria-labelledby="ladder-heading" className="overflow-hidden">
          <PanelHeader>
            <h2 id="ladder-heading" className="m-0 font-semibold text-base">
              The ladder it would have opened
            </h2>
            {ladder ? (
              <span className="text-muted-foreground text-xs">
                Median {formatStrike(ladder.median, "fdv")}, spread {ladder.spread.toFixed(2)}
              </span>
            ) : null}
          </PanelHeader>
          {ladder ? (
            <>
              <div className="grid grid-cols-[minmax(0,1fr)_auto_72px] gap-3 border-line border-b px-5 py-2.5 text-muted-foreground text-xs">
                <span>FDV above</span>
                <span className="text-right">Starting odds</span>
                <span className="text-right">Result</span>
              </div>
              <ol className="m-0 list-none p-0">
                {ladder.rungs.map((rung) => (
                  <li
                    key={rung.strike}
                    className="grid grid-cols-[minmax(0,1fr)_auto_72px] items-center gap-3 border-line border-b px-5 py-3 text-sm last:border-b-0"
                  >
                    <Num value={rung.strike}>{formatStrike(rung.strike, "fdv")}</Num>
                    <Num value={rung.probability} className="text-right">
                      {formatOdds(rung.probability)}
                    </Num>
                    <span className="flex justify-end">
                      {rung.outcome ? (
                        <OutcomeTag side={rung.outcome === "YES" ? "yes" : "no"} />
                      ) : (
                        <span className="text-muted-foreground text-xs">Review</span>
                      )}
                    </span>
                  </li>
                ))}
              </ol>
              <p className="m-0 border-line border-t px-5 py-3 text-muted-foreground text-xs leading-relaxed">
                Odds from {ladder.comps.length} earlier launches:{" "}
                {ladder.comps.map((c) => c.symbol).join(", ")} (rules 5.2, 5.3, 7).
              </p>
            </>
          ) : (
            <p className="m-0 p-5 text-muted-foreground text-sm leading-relaxed">
              Fewer than two replayed launches had settled before {result.symbol} launched, so there
              is no model to set its starting odds without hindsight.
            </p>
          )}
        </Panel>

        <Panel aria-labelledby="window-heading" className="overflow-hidden">
          <PanelHeader>
            <h2 id="window-heading" className="m-0 font-semibold text-base">
              The settlement window
            </h2>
            <span className="text-muted-foreground text-xs">
              {formatUtcClock(iso(result.windowStart))} to {formatUtcClock(iso(result.settleTime))}
              {quote ? `, in ${quote}` : ""}
            </span>
          </PanelHeader>
          {rows.length > 0 && quote !== "SOL" ? (
            <>
              <div className="border-line border-b px-5 pt-4 pb-3">
                <WindowChart
                  labels={rows.map((row) => formatUtcClock(iso(row.time)).replace(" UTC", ""))}
                  series={[
                    {
                      name: shown?.name ?? "Reference pool",
                      values: rows.map((row) => (row.carried ? null : row.close)),
                      tone: "primary",
                      used: true,
                    },
                  ]}
                  average={shown?.twap.value ?? null}
                  averageLabel="30-minute TWAP"
                />
              </div>
              <details className="border-line border-b">
                <summary className="cursor-pointer px-5 py-3 text-muted-foreground text-xs">
                  Every minute
                </summary>
                <ol className="m-0 grid list-none grid-cols-2 p-0 sm:grid-cols-3">
                  {rows.map((row) => (
                    <li
                      key={row.time}
                      className="flex items-baseline justify-between gap-2 border-line border-b px-4 py-2 text-xs"
                    >
                      <span className="num text-muted-foreground">
                        {formatUtcClock(iso(row.time))}
                      </span>
                      <span
                        className={cn(
                          "num",
                          row.carried ? "text-muted-foreground" : "text-foreground",
                        )}
                        title={
                          row.carried
                            ? "No trade this minute: the last close carries forward"
                            : undefined
                        }
                      >
                        {quotePrice(row.close, quote)}
                        {row.carried ? " ↓" : ""}
                      </span>
                    </li>
                  ))}
                </ol>
              </details>
            </>
          ) : rows.length > 0 ? (
            <ol className="m-0 grid list-none grid-cols-2 p-0 sm:grid-cols-3">
              {rows.map((row) => (
                <li
                  key={row.time}
                  className="flex items-baseline justify-between gap-2 border-line border-b px-4 py-2 text-xs"
                >
                  <span className="num text-muted-foreground">{formatUtcClock(iso(row.time))}</span>
                  <span
                    className={cn("num", row.carried ? "text-muted-foreground" : "text-foreground")}
                    title={
                      row.carried
                        ? "No trade this minute: the last close carries forward"
                        : undefined
                    }
                  >
                    {quotePrice(row.close, quote)}
                    {row.carried ? " ↓" : ""}
                  </span>
                </li>
              ))}
            </ol>
          ) : (
            <p className="m-0 p-5 text-muted-foreground text-sm">No pool traded in the window.</p>
          )}
          {shown ? (
            <p className="m-0 px-5 py-3 text-muted-foreground text-xs leading-relaxed">
              <a href={poolLink(shown.address)} target="_blank" rel="noopener" className="text-yes">
                {shown.name}
              </a>{" "}
              on {shown.dex ?? "an unknown DEX"}. ↓ marks a minute without trades, carried forward
              from the last close.
              {result.solPool && result.solUsd?.value
                ? ` Converted at SOL's own TWAP of ${formatSettlementValue(result.solUsd.value)}.`
                : ""}
            </p>
          ) : null}
        </Panel>
      </div>

      <Panel aria-labelledby="pools-heading" className="overflow-hidden">
        <PanelHeader>
          <h2 id="pools-heading" className="m-0 font-semibold text-base">
            Every trusted pool, by minutes traded
          </h2>
          <span className="text-muted-foreground text-xs">
            The first with a valid price in USD settles
          </span>
        </PanelHeader>
        <div className="hidden grid-cols-[minmax(0,1.6fr)_repeat(3,minmax(0,1fr))] gap-3 border-line border-b px-5 py-2.5 text-muted-foreground text-xs sm:grid">
          <span>Pool</span>
          <span className="text-right">Minutes traded</span>
          <span className="text-right">TWAP</span>
          <span className="text-right">In USD</span>
        </div>
        <ol className="m-0 list-none p-0">
          {result.pools.map((pool) => {
            const q = QUOTES[pool.counterToken] ?? shortAddress(pool.counterToken);
            const used = pool.address === result.reference?.address;
            return (
              <li
                key={pool.address}
                className={cn(
                  "grid grid-cols-[minmax(0,1fr)_auto] gap-x-3 gap-y-1 border-line border-b px-5 py-3 text-sm last:border-b-0 sm:grid-cols-[minmax(0,1.6fr)_repeat(3,minmax(0,1fr))]",
                  used && "bg-sel",
                )}
              >
                <span className="flex min-w-0 items-baseline gap-2">
                  <a
                    href={poolLink(pool.address)}
                    target="_blank"
                    rel="noopener"
                    className="truncate text-foreground"
                  >
                    {pool.name}
                  </a>
                  <span className="shrink-0 text-muted-foreground text-xs">{pool.dex}</span>
                </span>
                <Num value={pool.twap.coverage} className="text-right">
                  {`${Math.round(pool.twap.coverage * minutes)} of ${minutes}`}
                </Num>
                <span className="num text-muted-foreground text-xs sm:text-right sm:text-sm">
                  {pool.twap.valid ? quotePrice(pool.twap.value, q) : "not valid"}
                </span>
                <span className="num text-right text-xs sm:text-sm">
                  {pool.usd.valid ? formatSettlementValue(pool.usd.value) : "—"}
                </span>
              </li>
            );
          })}
        </ol>
      </Panel>

      <SourceNote>
        Inputs recorded {formatUtcDated(result.recordedAt)} from {result.requests} CoinGecko
        requests, each with its endpoint and time:{" "}
        <a href={RECORD_URL} target="_blank" rel="noopener" className="text-yes">
          the record
        </a>
        . The engine reruns on it whenever this page renders.
      </SourceNote>
    </PageShell>
  );
}
