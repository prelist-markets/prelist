import { ArrowRight } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { connection } from "next/server";
import { Suspense } from "react";
import { Countdown } from "@/components/ladder/countdown";
import { rangeLabel } from "@/components/ladder/distribution";
import { MiniLadder } from "@/components/ladders/mini-ladder";
import { OutcomeStrip } from "@/components/ladders/outcome-strip";
import { PageShell } from "@/components/layout/page-shell";
import { Notice, Skeleton } from "@/components/ui/notice";
import { Num } from "@/components/ui/num";
import { Panel, PanelHeader } from "@/components/ui/panel";
import { formatChance, formatUsd } from "@/lib/format";
import { strikeFormat } from "@/lib/ladder";
import { formatUtc } from "@/lib/time";
import { getLadderList, type LadderListItem } from "@/server/home";

export const metadata: Metadata = {
  title: "Ladders",
  description: "Price ladders trading now on Solana devnet, and the latest settled ones.",
};

function strikeSpan(item: LadderListItem): string {
  return strikeFormat(item.kind).range(item.lowestStrike, item.highestStrike);
}

function LiveCard({ item, serverNow }: { item: LadderListItem; serverNow: number }) {
  return (
    <Link
      href={`/l/${item.id}`}
      className="group flex flex-col rounded-xl border border-line bg-panel text-foreground no-underline transition-[border-color] duration-150 ease-out hover:border-line-strong"
    >
      <div className="flex items-start justify-between gap-4 border-line border-b px-5 py-4">
        <span className="flex min-w-0 flex-col gap-0.5">
          <span className="font-medium">
            {item.kind === "launch" ? `${item.assetSymbol} FDV` : item.assetSymbol} on{" "}
            {formatUtc(item.settleTime)}
          </span>
          <span className="num text-muted-foreground text-xs">
            {item.rungs.length} rungs, {strikeSpan(item)}
          </span>
        </span>
        <span className="flex shrink-0 flex-col items-end gap-0.5 text-right">
          <span className="text-muted-foreground text-xs">
            {item.status === "review" ? "Status" : "Closes in"}
          </span>
          {item.status === "review" ? (
            <span className="text-sm">Under review</span>
          ) : (
            <span className="text-sm">
              <Countdown to={item.settleTime} serverNow={serverNow} />
            </span>
          )}
        </span>
      </div>
      <div className="px-5 py-3">
        <MiniLadder rungs={item.rungs} spot={item.spot} asset={item.assetSymbol} kind={item.kind} />
      </div>
      <div className="mt-auto flex items-center justify-between gap-3 border-line border-t px-5 py-3.5 text-sm">
        <span className="text-muted-foreground">
          {item.likely ? (
            <>
              Most likely{" "}
              <Num value={null} className="text-foreground">
                {rangeLabel(item.likely, strikeFormat(item.kind))}
              </Num>
              ,{" "}
              <Num value={item.likely.probability} className="text-foreground">
                {formatChance(item.likely.probability)}
              </Num>
            </>
          ) : item.outOfOrder ? (
            "Odds out of order"
          ) : (
            "No live odds"
          )}
          <span aria-hidden> · </span>
          <Num value={item.liquidityUsdc}>
            {formatUsd(item.liquidityUsdc, { context: "compact" })}
          </Num>{" "}
          seeded
        </span>
        <ArrowRight
          aria-hidden
          className="size-4 shrink-0 text-yes transition-transform duration-150 ease-out group-hover:translate-x-0.5"
        />
      </div>
    </Link>
  );
}

function SettledRow({ item }: { item: LadderListItem }) {
  return (
    <div className="grid grid-cols-1 items-center gap-3 border-line border-b px-5 py-4 text-sm last:border-b-0 md:grid-cols-[minmax(0,1fr)_minmax(0,1.3fr)_auto] md:gap-8">
      <Link
        href={`/l/${item.id}`}
        className="flex min-w-0 flex-col gap-0.5 text-foreground no-underline hover:underline"
      >
        <span className="truncate font-medium">
          {item.kind === "launch" ? `${item.assetSymbol} FDV` : item.assetSymbol} on{" "}
          {formatUtc(item.settleTime)}
        </span>
        <span className="num text-muted-foreground text-xs">
          {item.rungs.filter((r) => r.outcome === "YES").length} YES,{" "}
          {item.rungs.filter((r) => r.outcome === "NO").length} NO ·{" "}
          {formatUsd(item.liquidityUsdc, { context: "compact" })} seeded
        </span>
      </Link>
      <OutcomeStrip rungs={item.rungs} value={item.settlementValue} />
      <Link href={`/evidence/${item.id}`} className="text-yes md:text-right">
        Evidence
      </Link>
    </div>
  );
}

async function Ladders() {
  await connection();
  const serverNow = Date.now();
  const list = await getLadderList().catch(() => null);
  if (!list) {
    return (
      <Notice title="Ladders are unavailable right now">
        The database didn't answer. Reload in a moment.
      </Notice>
    );
  }
  return (
    <>
      <section aria-labelledby="live-heading" className="flex flex-col gap-4">
        <div className="flex items-baseline justify-between gap-3">
          <h2 id="live-heading" className="m-0 font-semibold text-lg">
            Trading now
          </h2>
          <span className="text-muted-foreground text-xs">Soonest close first</span>
        </div>
        {list.live.length === 0 ? (
          <Panel className="px-5 py-6 text-muted-foreground text-sm">
            No ladders are trading right now. A new SOL ladder opens every day; settled ladders and
            their evidence are below.
          </Panel>
        ) : (
          <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
            {list.live.map((item) => (
              <LiveCard key={item.id} item={item} serverNow={serverNow} />
            ))}
          </div>
        )}
      </section>

      {list.settled.length > 0 ? (
        <Panel aria-labelledby="settled-heading" className="overflow-hidden">
          <PanelHeader>
            <h2 id="settled-heading" className="m-0 font-semibold text-base">
              Recently settled
            </h2>
            <span className="text-muted-foreground text-xs">
              <span className="text-yes">YES</span> below the settled price,{" "}
              <span className="text-no">NO</span> above
            </span>
          </PanelHeader>
          {list.settled.map((item) => (
            <SettledRow key={item.id} item={item} />
          ))}
        </Panel>
      ) : null}
    </>
  );
}

function LaddersSkeleton() {
  return (
    <div aria-busy className="flex flex-col gap-6">
      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
        <Skeleton className="h-80 w-full rounded-xl" />
      </div>
      <Skeleton className="h-64 w-full rounded-xl" />
    </div>
  );
}

export default function LaddersPage() {
  return (
    <PageShell>
      <section className="flex max-w-[680px] flex-col gap-3">
        <h1 className="m-0 text-balance font-semibold text-[28px] leading-tight tracking-[-0.025em] sm:text-[34px]">
          Ladders
        </h1>
        <p className="m-0 text-muted-foreground leading-relaxed">
          Live odds for each strike, and how recent ladders settled.
        </p>
      </section>
      <Suspense fallback={<LaddersSkeleton />}>
        <Ladders />
      </Suspense>
    </PageShell>
  );
}
