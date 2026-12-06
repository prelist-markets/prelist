import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { Suspense } from "react";
import { WindowChart, type WindowSeries } from "@/components/charts/window-chart";
import { SourceNote } from "@/components/layout/data-attribution";
import { PageShell } from "@/components/layout/page-shell";
import { Skeleton } from "@/components/ui/notice";
import { Num } from "@/components/ui/num";
import { OutcomeTag } from "@/components/ui/outcome";
import { Panel, PanelHeader } from "@/components/ui/panel";
import { Stat, StatList } from "@/components/ui/stat";
import { formatPercent, formatSettlementValue, formatUsd, plainDecimal } from "@/lib/format";
import { ladderSubject, strikeFormat } from "@/lib/ladder";
import { explorerAddress, explorerTx, formatUtc, formatUtcClock, shortAddress } from "@/lib/time";
import { cn } from "@/lib/utils";
import { getEvidenceView, windowMinutes, windowRows } from "@/server/evidence";
import { getLadderView } from "@/server/ladders";

export async function generateMetadata({ params }: PageProps<"/evidence/[id]">): Promise<Metadata> {
  const { id } = await params;
  await connection();
  const ladder = await getLadderView(id).catch(() => null);
  return {
    title: ladder
      ? `Evidence: ${ladder.assetSymbol} on ${formatUtc(ladder.settleTime)}`
      : "Evidence",
    description: "Every input, check and transaction behind a Prelist settlement.",
  };
}

function poolLink(pool: string): string {
  return `https://www.geckoterminal.com/solana/pools/${pool}`;
}

const CROSS_CHECK_NAMES: Record<string, string> = {
  pyth: "Pyth SOL/USD",
  "backup-twap": "Backup pool TWAP",
};

const SOURCE_NAMES: Record<string, string> = {
  twap: "Reference pool",
  "backup-twap": "Backup pool",
};

/** The minutes inside [T − window, T), with each source's value for that minute. */

const QUOTE_SYMBOLS: Record<string, string> = {
  EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v: "USDC",
  Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB: "USDT",
  So11111111111111111111111111111111111111112: "SOL",
};

/** A minute close in its pool's own unit: dollars for stablecoin pools, SOL for SOL pools. */
function Price({ value, used, quote }: { value: number | null; used?: boolean; quote?: string }) {
  const text =
    value === null
      ? "—"
      : quote === "SOL"
        ? `${plainDecimal(Number(value.toPrecision(6)))} SOL`
        : formatSettlementValue(value);
  return (
    <Num
      value={value}
      className={cn("text-right", used ? "text-foreground" : "text-muted-foreground")}
    >
      {text}
    </Num>
  );
}

const WINDOW_GRID = "grid grid-cols-[72px_repeat(3,minmax(0,1fr))] items-center gap-3";

async function Evidence({ params }: { params: PageProps<"/evidence/[id]">["params"] }) {
  const { id } = await params;
  await connection();
  const [view, ladder] = await Promise.all([getEvidenceView(id), getLadderView(id)]);
  if (!view || !ladder) notFound();
  const { record, publishedAt } = view;
  const value = record.value;
  const minutes = value ? windowMinutes(value.method) : null;
  const rows = minutes ? windowRows(record, minutes) : [];
  const covered = rows.filter((row) => row.reference !== null).length;
  const usedBackup = value?.source === "backup-twap";
  const quoteSymbol = (mint: string | null | undefined) =>
    mint ? (QUOTE_SYMBOLS[mint] ?? shortAddress(mint)) : undefined;
  const referenceQuote = quoteSymbol(record.inputs.referenceQuote);
  const backupQuote = quoteSymbol(record.inputs.backupQuote);
  // SOL-quoted closes aren't dollars, so only dollar-comparable sources share the chart.
  const inDollars = (quote: string | undefined) => quote !== "SOL";
  const chartSeries: WindowSeries[] = [
    ...(inDollars(referenceQuote) && rows.some((r) => r.reference !== null)
      ? [
          {
            name: "Reference pool",
            values: rows.map((r) => r.reference),
            tone: "primary" as const,
            used: !usedBackup,
          },
        ]
      : []),
    ...(inDollars(backupQuote) && rows.some((r) => r.backup !== null)
      ? [
          {
            name: "Backup pool",
            values: rows.map((r) => r.backup),
            tone: "muted" as const,
            used: usedBackup,
          },
        ]
      : []),
    ...(rows.some((r) => r.pyth !== null)
      ? [{ name: "Pyth", values: rows.map((r) => r.pyth), tone: "neutral" as const }]
      : []),
  ];
  const crossName = record.checks.crossCheckSource
    ? (CROSS_CHECK_NAMES[record.checks.crossCheckSource] ?? record.checks.crossCheckSource)
    : null;

  return (
    <>
      <section className="flex flex-col gap-4">
        <nav aria-label="Breadcrumb" className="flex gap-2 text-muted-foreground text-sm">
          <Link href="/evidence" className="text-inherit">
            Evidence
          </Link>
          <span aria-hidden>/</span>
          <Link href={`/l/${ladder.id}`} className="text-inherit">
            {ladder.assetSymbol} on {formatUtc(ladder.settleTime)}
          </Link>
        </nav>
        <h1 className="m-0 text-balance font-semibold text-[28px] leading-tight tracking-[-0.025em] sm:text-[34px]">
          {value ? (
            <>
              {ladder.assetSymbol} settled at{" "}
              <Num value={value.usd}>{formatSettlementValue(value.usd)}</Num>
            </>
          ) : (
            `Every ${ladder.assetSymbol} rung resolved NO`
          )}
        </h1>
        <p className="m-0 text-muted-foreground text-sm">
          Settlement time {formatUtc(record.settleTime)}. Rules {record.ruleVersion}, fixed when the
          ladder opened. Decided {record.decidedAt ? formatUtc(record.decidedAt) : "—"}, published{" "}
          {formatUtc(publishedAt)}.{" "}
          <a href={`/api/evidence/${ladder.id}`} className="text-yes">
            Raw record (JSON)
          </a>
        </p>
      </section>

      <StatList aria-label="Settlement summary">
        <Stat label="Method">{minutes ? `${minutes}-minute TWAP` : "—"}</Stat>
        <Stat label="Source">
          {value?.source ? (SOURCE_NAMES[value.source] ?? value.source) : "—"}
        </Stat>
        <Stat label="Coverage">
          {minutes ? <Num value={covered}>{`${covered} of ${minutes} min`}</Num> : "—"}
        </Stat>
        <Stat label={crossName ? `Gap to ${crossName}` : "Cross-check"}>
          <Num value={record.checks.crossCheckDiffPct}>
            {formatPercent(record.checks.crossCheckDiffPct)}
          </Num>
        </Stat>
      </StatList>

      {record.allNoReason ? (
        <Panel className="p-5 text-sm">
          <p className="m-0">Every rung resolved NO: {record.allNoReason}</p>
        </Panel>
      ) : null}

      {minutes ? (
        <Panel aria-labelledby="window-heading" className="overflow-hidden">
          <PanelHeader>
            <h2 id="window-heading" className="m-0 font-semibold text-base">
              The settlement window
            </h2>
            <span className="text-muted-foreground text-xs">
              {formatUtcClock(
                new Date(Date.parse(record.settleTime) - minutes * 60_000).toISOString(),
              ).replace(" UTC", "")}
              –{formatUtcClock(record.settleTime)}
              {referenceQuote
                ? referenceQuote === "SOL"
                  ? " · pool prices in SOL"
                  : ` · ${referenceQuote} counted as $1`
                : " · USD from the data provider (rules v1)"}
            </span>
          </PanelHeader>
          {chartSeries.length > 0 ? (
            <div className="border-line border-b px-5 pt-4 pb-3">
              <WindowChart
                labels={rows.map((row) =>
                  formatUtcClock(new Date(row.time * 1_000).toISOString()).replace(" UTC", ""),
                )}
                series={chartSeries}
                average={value?.usd ?? null}
                averageLabel="Settlement value"
              />
            </div>
          ) : null}
          <div
            className={cn(
              WINDOW_GRID,
              "border-line border-b px-5 py-2.5 text-muted-foreground text-xs",
            )}
          >
            <span>Minute</span>
            <span className="text-right">
              {record.inputs.pool ? (
                <a
                  href={poolLink(record.inputs.pool)}
                  target="_blank"
                  rel="noopener"
                  className="text-inherit"
                >
                  Reference pool
                </a>
              ) : (
                "Reference pool"
              )}
            </span>
            <span className="text-right">
              {record.inputs.backupPool ? (
                <a
                  href={poolLink(record.inputs.backupPool)}
                  target="_blank"
                  rel="noopener"
                  className="text-inherit"
                >
                  Backup pool
                </a>
              ) : (
                "Backup pool"
              )}
            </span>
            <span className="text-right">Pyth</span>
          </div>
          {rows.map((row) => (
            <div
              key={row.time}
              className={cn(WINDOW_GRID, "border-line border-b px-5 py-2.5 text-sm")}
            >
              <span className="num text-muted-foreground">
                {formatUtcClock(new Date(row.time * 1_000).toISOString()).replace(" UTC", "")}
              </span>
              <Price value={row.reference} used={!usedBackup} quote={referenceQuote} />
              <Price value={row.backup} used={usedBackup} quote={backupQuote} />
              <Price value={row.pyth} />
            </div>
          ))}
          <div className={cn(WINDOW_GRID, "px-5 py-3 text-sm")}>
            <span className="font-medium">Average</span>
            <span className="col-span-3 text-right">
              {value ? (
                <Num value={value.usd} className="font-semibold">
                  {formatSettlementValue(value.usd)}
                </Num>
              ) : (
                "—"
              )}
            </span>
          </div>
        </Panel>
      ) : null}

      <Panel aria-labelledby="rungs-heading" className="overflow-hidden">
        <PanelHeader>
          <h2 id="rungs-heading" className="m-0 font-semibold text-base">
            Resolutions
          </h2>
          <span className="text-muted-foreground text-xs">
            YES when the value is above the strike
          </span>
        </PanelHeader>
        {[...record.rungs]
          .sort((a, b) => b.strike - a.strike)
          .map((rung) => (
            <div
              key={rung.index}
              className="grid grid-cols-[minmax(0,1fr)_auto_auto] items-center gap-4 border-line border-b px-5 py-3 text-sm last:border-b-0"
            >
              <span>
                {ladderSubject(ladder)} above{" "}
                <Num value={rung.strike}>{strikeFormat(ladder.kind).strike(rung.strike)}</Num>
              </span>
              {rung.outcome ? (
                <OutcomeTag side={rung.outcome === "YES" ? "yes" : "no"} />
              ) : (
                <span>—</span>
              )}
              {rung.signature ? (
                <a
                  href={explorerTx(rung.signature)}
                  target="_blank"
                  rel="noopener"
                  className="num text-xs text-yes"
                >
                  {shortAddress(rung.signature)}
                </a>
              ) : (
                <span className="text-muted-foreground text-xs">Pending</span>
              )}
            </div>
          ))}
      </Panel>

      <Panel aria-labelledby="inputs-heading" className="overflow-hidden">
        <PanelHeader>
          <h2 id="inputs-heading" className="m-0 font-semibold text-base">
            Inputs and requests
          </h2>
          <SourceNote />
        </PanelHeader>
        <dl className="m-0 flex flex-col gap-2.5 border-line border-b px-5 py-4 text-sm">
          {record.inputs.pool ? (
            <div className="flex flex-wrap justify-between gap-2">
              <dt className="text-muted-foreground">Reference pool</dt>
              <dd className="m-0">
                <a
                  href={poolLink(record.inputs.pool)}
                  target="_blank"
                  rel="noopener"
                  className="num text-yes"
                >
                  {shortAddress(record.inputs.pool)}
                </a>
              </dd>
            </div>
          ) : null}
          {record.inputs.poolLiquidityUsd ? (
            <div className="flex flex-wrap justify-between gap-2">
              <dt className="text-muted-foreground">Pool liquidity at settlement</dt>
              <dd className="m-0">
                <Num value={record.inputs.poolLiquidityUsd}>
                  {formatUsd(record.inputs.poolLiquidityUsd, { context: "compact" })}
                </Num>
              </dd>
            </div>
          ) : null}
          {record.inputs.pythSamples[0]?.account ? (
            <div className="flex flex-wrap justify-between gap-2">
              <dt className="text-muted-foreground">Pyth price account (mainnet)</dt>
              <dd className="m-0">
                <a
                  href={explorerAddress(record.inputs.pythSamples[0].account).replace(
                    "?cluster=devnet",
                    "",
                  )}
                  target="_blank"
                  rel="noopener"
                  className="num text-yes"
                >
                  {shortAddress(record.inputs.pythSamples[0].account)}
                </a>
              </dd>
            </div>
          ) : null}
          <div className="flex flex-wrap justify-between gap-2">
            <dt className="text-muted-foreground">Data errors</dt>
            <dd className="m-0">
              {record.checks.dataErrors.length === 0 ? "None" : record.checks.dataErrors.length}
            </dd>
          </div>
        </dl>
        <ol className="m-0 list-none p-0">
          {record.sources.map((source) => (
            <li
              // Paged requests share an endpoint; their parameters and time tell them apart.
              key={`${source.endpoint}:${source.fetchedAt}:${JSON.stringify(source.params ?? null)}`}
              className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 border-line border-b px-5 py-2.5 text-xs last:border-b-0"
            >
              <code className="num min-w-0 break-all text-foreground">GET {source.endpoint}</code>
              <span className="num text-muted-foreground">{formatUtcClock(source.fetchedAt)}</span>
            </li>
          ))}
        </ol>
      </Panel>
    </>
  );
}

function EvidenceSkeleton() {
  return (
    <div aria-busy className="flex flex-col gap-6">
      <Skeleton className="h-4 w-40" />
      <Skeleton className="h-10 w-2/3" />
      <Skeleton className="h-72 w-full rounded-xl" />
    </div>
  );
}

export default function EvidencePage({ params }: PageProps<"/evidence/[id]">) {
  return (
    <PageShell>
      <Suspense fallback={<EvidenceSkeleton />}>
        <Evidence params={params} />
      </Suspense>
    </PageShell>
  );
}
