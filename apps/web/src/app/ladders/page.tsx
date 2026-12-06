import { ArrowRight } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { connection } from "next/server";
import { Suspense } from "react";
import { Countdown } from "@/components/ladder/countdown";
import { ForecastStrip } from "@/components/ladders/forecast-strip";
import { OutcomeStrip } from "@/components/ladders/outcome-strip";
import { PageShell } from "@/components/layout/page-shell";
import { Notice, Skeleton } from "@/components/ui/notice";
import { Num } from "@/components/ui/num";
import { Panel, PanelHeader } from "@/components/ui/panel";
import { formatUsd } from "@/lib/format";
import { strikeFormat } from "@/lib/ladder";
import { formatUtc } from "@/lib/time";
import { cn } from "@/lib/utils";
import { getLadderList, type LadderListItem } from "@/server/home";

export const metadata: Metadata = {
  title: "Ladders",
  description:
    "Launch and price ladders trading now on Solana devnet, and the latest settled ones.",
};

type Show = "all" | "launch" | "price";

const FILTERS: { value: Show; label: string }[] = [
  { value: "all", label: "All" },
  { value: "launch", label: "Launches" },
  { value: "price", label: "Price" },
];

// Desktop columns: ladder, forecast, where it sits, closes, seeded, arrow.
const COLUMNS =
  "md:grid-cols-[minmax(0,1fr)_112px_minmax(140px,200px)_96px_80px_16px] md:items-center md:gap-6";

/** "SOL · Fri 11 Dec" or "GARDEN FDV · Sat 12 Dec": the close's clock time goes on the second line. */
function rowTitle(item: LadderListItem): string {
  const [date] = formatUtc(item.settleTime).split(",");
  return `${item.kind === "launch" ? `${item.assetSymbol} FDV` : item.assetSymbol} · ${date}`;
}

/** "16:00 UTC" */
function closeClock(item: LadderListItem): string {
  return formatUtc(item.settleTime).split(", ")[1] ?? "";
}

function KindTag({ kind }: { kind: LadderListItem["kind"] }) {
  return (
    <span
      className={cn(
        "inline-flex h-5 shrink-0 items-center rounded px-1.5 font-medium text-[11px]",
        kind === "launch" ? "bg-yes-tint text-yes" : "border border-line text-muted-foreground",
      )}
    >
      {kind === "launch" ? "Launch" : "Price"}
    </span>
  );
}

function LiveRow({ item, serverNow }: { item: LadderListItem; serverNow: number }) {
  const fmt = strikeFormat(item.kind);
  const band = item.forecast;
  return (
    <li className="border-line border-b last:border-b-0">
      <Link
        href={`/l/${item.id}`}
        className={cn(
          "group grid grid-cols-[minmax(0,1fr)_auto] gap-x-4 gap-y-2.5 px-5 py-4 text-foreground no-underline transition-colors duration-150 ease-out hover:bg-raised",
          COLUMNS,
        )}
      >
        <span className="flex min-w-0 flex-col gap-1">
          <span className="flex min-w-0 items-center gap-2">
            <KindTag kind={item.kind} />
            <span className="font-medium md:truncate">{rowTitle(item)}</span>
          </span>
          <span className="num text-muted-foreground text-xs">
            {closeClock(item)} · {item.rungs.length} rungs ·{" "}
            {fmt.range(item.lowestStrike, item.highestStrike)}
          </span>
        </span>

        <span className="flex flex-col items-end gap-0.5 md:items-start">
          <span className="num font-medium text-[17px]">{band ? fmt.strike(band.mid) : "—"}</span>
          <span className="text-muted-foreground text-xs md:hidden">median</span>
        </span>

        <span className="col-span-2 flex flex-col gap-1.5 md:col-span-1">
          <ForecastStrip
            lowest={item.lowestStrike}
            highest={item.highestStrike}
            band={band}
            kind={item.kind}
          />
          <span className="num text-muted-foreground text-xs">
            {band
              ? `50% in ${fmt.range(band.low, band.high)}`
              : item.outOfOrder
                ? "Odds out of order"
                : "No live odds"}
          </span>
        </span>

        <span className="flex gap-1 text-muted-foreground text-xs md:flex-col md:gap-0.5 md:text-sm md:text-foreground">
          <span className="md:hidden">Closes in</span>
          {item.status === "review" ? (
            "Under review"
          ) : (
            <Countdown to={item.settleTime} serverNow={serverNow} />
          )}
        </span>

        <span className="flex justify-end gap-1 text-muted-foreground text-xs md:block md:text-sm md:text-foreground">
          <Num value={item.liquidityUsdc}>
            {formatUsd(item.liquidityUsdc, { context: "compact" })}
          </Num>
          <span className="md:hidden">seeded</span>
        </span>

        <ArrowRight
          aria-hidden
          className="hidden size-4 text-yes transition-transform duration-150 ease-out group-hover:translate-x-0.5 md:block"
        />
      </Link>
    </li>
  );
}

function ColumnHeads() {
  return (
    <div
      aria-hidden
      className={cn(
        "hidden border-line border-b px-5 py-2.5 text-muted-foreground text-xs md:grid",
        COLUMNS,
      )}
    >
      <span>Ladder</span>
      <span>Forecast</span>
      <span>Where it sits</span>
      <span>Closes in</span>
      <span>Seeded</span>
      <span />
    </div>
  );
}

function SettledRow({ item }: { item: LadderListItem }) {
  const fmt = strikeFormat(item.kind);
  const yes = item.rungs.filter((r) => r.outcome === "YES").length;
  return (
    <li className="grid grid-cols-1 items-center gap-3 border-line border-b px-5 py-4 text-sm last:border-b-0 md:grid-cols-[minmax(0,1fr)_112px_minmax(0,1.3fr)_auto] md:gap-6">
      <Link
        href={`/l/${item.id}`}
        className="flex min-w-0 flex-col gap-1 text-foreground no-underline hover:underline"
      >
        <span className="flex min-w-0 items-center gap-2">
          <KindTag kind={item.kind} />
          <span className="font-medium md:truncate">{rowTitle(item)}</span>
        </span>
        <span className="num text-muted-foreground text-xs">
          {yes} YES, {item.rungs.length - yes} NO
        </span>
      </Link>
      <span className="flex items-baseline gap-2 md:flex-col md:gap-0">
        <span className="text-muted-foreground text-xs md:hidden">Settled at</span>
        <Num value={item.settlementValue} className="font-medium">
          {fmt.value(item.settlementValue)}
        </Num>
      </span>
      <OutcomeStrip
        rungs={item.rungs}
        value={item.settlementValue}
        kind={item.kind === "launch" ? "fdv" : "price"}
      />
      <Link href={`/evidence/${item.id}`} className="text-yes md:text-right">
        Evidence
      </Link>
    </li>
  );
}

function parseShow(value: string | string[] | undefined): Show {
  return value === "launch" || value === "price" ? value : "all";
}

async function Ladders({ searchParams }: { searchParams: PageProps<"/ladders">["searchParams"] }) {
  await connection();
  const show = parseShow((await searchParams).show);
  const serverNow = Date.now();
  const list = await getLadderList().catch(() => null);
  if (!list) {
    return (
      <Notice title="Ladders are unavailable right now">
        The database didn't answer. Reload in a moment.
      </Notice>
    );
  }
  // Launches lead: they are rarer and are what Prelist is for. Each group keeps soonest close first.
  const live = [...list.live].sort((a, b) =>
    a.kind === b.kind ? a.settleTime.localeCompare(b.settleTime) : a.kind === "launch" ? -1 : 1,
  );
  const count = (kind: Show) =>
    kind === "all" ? live.length : live.filter((item) => item.kind === kind).length;
  const shown = show === "all" ? live : live.filter((item) => item.kind === show);
  const settled = show === "all" ? list.settled : list.settled.filter((i) => i.kind === show);

  return (
    <>
      <section aria-labelledby="live-heading" className="flex flex-col gap-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 id="live-heading" className="m-0 font-semibold text-lg">
            Trading now
          </h2>
          <nav
            aria-label="Filter ladders"
            className="flex gap-0.5 rounded-lg border border-line bg-panel p-[3px]"
          >
            {FILTERS.map((filter) => (
              <Link
                key={filter.value}
                href={filter.value === "all" ? "/ladders" : `/ladders?show=${filter.value}`}
                aria-current={show === filter.value ? "page" : undefined}
                scroll={false}
                className={cn(
                  "flex h-8 items-center gap-1.5 rounded-md px-3 text-sm no-underline transition-colors duration-150 ease-out",
                  show === filter.value
                    ? "bg-raised font-medium text-foreground"
                    : "text-muted-foreground hover:text-foreground",
                )}
              >
                {filter.label}
                <span className="num text-muted-foreground text-xs">{count(filter.value)}</span>
              </Link>
            ))}
          </nav>
        </div>
        <Panel className="overflow-hidden">
          {shown.length === 0 ? (
            <p className="m-0 px-5 py-6 text-muted-foreground text-sm">
              {show === "launch"
                ? "No launch ladders are trading right now. One opens when a launch time is announced."
                : "No ladders are trading right now. A new SOL ladder opens every day."}
            </p>
          ) : (
            <>
              <ColumnHeads />
              <ul className="m-0 list-none p-0">
                {shown.map((item) => (
                  <LiveRow key={item.id} item={item} serverNow={serverNow} />
                ))}
              </ul>
            </>
          )}
        </Panel>
      </section>

      {settled.length > 0 ? (
        <Panel aria-labelledby="settled-heading" className="overflow-hidden">
          <PanelHeader>
            <h2 id="settled-heading" className="m-0 font-semibold text-base">
              Recently settled
            </h2>
            <span className="text-muted-foreground text-xs">
              <span className="text-yes">YES</span> below the settled value,{" "}
              <span className="text-no">NO</span> above
            </span>
          </PanelHeader>
          <ul className="m-0 list-none p-0">
            {settled.map((item) => (
              <SettledRow key={item.id} item={item} />
            ))}
          </ul>
        </Panel>
      ) : null}
    </>
  );
}

function LaddersSkeleton() {
  return (
    <div aria-busy className="flex flex-col gap-6">
      <Skeleton className="h-56 w-full rounded-xl" />
      <Skeleton className="h-64 w-full rounded-xl" />
    </div>
  );
}

export default function LaddersPage({ searchParams }: PageProps<"/ladders">) {
  return (
    <PageShell>
      <section className="flex max-w-[680px] flex-col gap-3">
        <h1 className="m-0 text-balance font-semibold text-[28px] leading-tight tracking-[-0.025em] sm:text-[34px]">
          Ladders
        </h1>
        <p className="m-0 text-muted-foreground leading-relaxed">
          Where each market expects its token to land, and how recent ladders settled.
        </p>
      </section>
      <Suspense fallback={<LaddersSkeleton />}>
        <Ladders searchParams={searchParams} />
      </Suspense>
    </PageShell>
  );
}
