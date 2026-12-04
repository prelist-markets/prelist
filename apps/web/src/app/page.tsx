import { ArrowRight } from "lucide-react";
import Link from "next/link";
import { connection } from "next/server";
import { Suspense } from "react";
import { Countdown } from "@/components/ladder/countdown";
import { rangeLabel } from "@/components/ladder/distribution";
import { PageShell } from "@/components/layout/page-shell";
import { Notice, Skeleton } from "@/components/ui/notice";
import { Num } from "@/components/ui/num";
import { Panel, PanelHeader } from "@/components/ui/panel";
import { formatChance, formatSettlementValue, formatStrike, formatUsd } from "@/lib/format";
import { formatUtc } from "@/lib/time";
import { cn } from "@/lib/utils";
import { getLadderList, type LadderListItem } from "@/server/home";

// Phones keep the ladder and its headline number; the detail columns join from md up.
const LIVE_GRID =
  "grid grid-cols-[minmax(0,1fr)_auto] items-center gap-4 md:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)_minmax(0,1.2fr)_minmax(0,0.8fr)_20px]";
const SETTLED_GRID =
  "grid grid-cols-[minmax(0,1fr)_auto] items-center gap-4 md:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)_minmax(0,1fr)_auto]";

function strikeSpan(item: LadderListItem): string {
  return `${formatStrike(item.lowestStrike)}–${formatStrike(item.highestStrike).replace("$", "")}`;
}

function LiveRow({ item, serverNow }: { item: LadderListItem; serverNow: number }) {
  return (
    <Link
      href={`/l/${item.id}`}
      className={cn(
        LIVE_GRID,
        "group border-line border-b px-5 py-4 text-foreground text-sm no-underline transition-[background-color] duration-150 ease-out last:border-b-0 hover:bg-raised",
      )}
    >
      <span className="flex min-w-0 flex-col gap-0.5">
        <span className="truncate font-medium">
          {item.assetSymbol} on {formatUtc(item.settleTime)}
        </span>
        <span className="num text-muted-foreground text-xs">
          {item.rungCount} rungs, {strikeSpan(item)}
        </span>
      </span>
      <span className="flex flex-col items-end gap-0.5 md:items-start">
        <span className="text-muted-foreground text-xs md:hidden">Closes in</span>
        {item.status === "review" ? (
          <span className="text-muted-foreground">Under review</span>
        ) : (
          <Countdown to={item.settleTime} serverNow={serverNow} />
        )}
      </span>
      <span className="hidden md:block">
        {item.likely ? (
          <>
            <Num value={null}>{rangeLabel(item.likely)}</Num>
            <span className="text-muted-foreground">, {formatChance(item.likely.probability)}</span>
          </>
        ) : (
          <span className="text-muted-foreground">—</span>
        )}
      </span>
      <Num value={item.liquidityUsdc} className="hidden md:block">
        {formatUsd(item.liquidityUsdc, { context: "compact" })}
      </Num>
      <ArrowRight
        aria-hidden
        className="hidden size-4 text-muted-foreground transition-transform duration-150 ease-out group-hover:translate-x-0.5 md:block"
      />
    </Link>
  );
}

function SettledRow({ item }: { item: LadderListItem }) {
  return (
    <div className={cn(SETTLED_GRID, "border-line border-b px-5 py-3.5 text-sm last:border-b-0")}>
      <Link
        href={`/l/${item.id}`}
        className="flex min-w-0 flex-col gap-0.5 text-foreground no-underline hover:underline"
      >
        <span className="truncate font-medium">
          {item.assetSymbol} on {formatUtc(item.settleTime)}
        </span>
        <span className="num text-muted-foreground text-xs">
          {item.rungCount} rungs, {strikeSpan(item)}
        </span>
      </Link>
      <Num value={item.settlementValue} className="text-right md:text-left">
        {formatSettlementValue(item.settlementValue)}
      </Num>
      <Num value={item.liquidityUsdc} className="hidden text-muted-foreground md:block">
        {formatUsd(item.liquidityUsdc, { context: "compact" })}
      </Num>
      <Link href={`/evidence/${item.id}`} className="hidden text-yes md:block">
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
      <Panel aria-labelledby="live-heading" className="overflow-hidden">
        <PanelHeader>
          <h2 id="live-heading" className="m-0 font-semibold text-base">
            Trading now
          </h2>
          <span className="text-muted-foreground text-xs">Soonest close first</span>
        </PanelHeader>
        {list.live.length === 0 ? (
          <p className="m-0 px-5 py-6 text-muted-foreground text-sm">
            No ladders are trading right now. Settled ladders and their evidence are below.
          </p>
        ) : (
          <>
            <div
              className={cn(
                LIVE_GRID,
                "hidden border-line border-b px-5 py-2.5 text-muted-foreground text-xs md:grid",
              )}
            >
              <span>Ladder</span>
              <span>Closes in</span>
              <span>Most likely range</span>
              <span>Liquidity</span>
              <span />
            </div>
            {list.live.map((item) => (
              <LiveRow key={item.id} item={item} serverNow={serverNow} />
            ))}
          </>
        )}
      </Panel>

      {list.settled.length > 0 ? (
        <Panel aria-labelledby="settled-heading" className="overflow-hidden">
          <PanelHeader>
            <h2 id="settled-heading" className="m-0 font-semibold text-base">
              Recently settled
            </h2>
            <span className="text-muted-foreground text-xs">Every input is published</span>
          </PanelHeader>
          <div
            className={cn(
              SETTLED_GRID,
              "hidden border-line border-b px-5 py-2.5 text-muted-foreground text-xs md:grid",
            )}
          >
            <span>Ladder</span>
            <span>Settled at</span>
            <span>Liquidity</span>
            <span>Record</span>
          </div>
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
      <Skeleton className="h-64 w-full rounded-xl" />
      <Skeleton className="h-48 w-full rounded-xl" />
    </div>
  );
}

export default function HomePage() {
  return (
    <PageShell>
      <section className="flex max-w-[680px] flex-col gap-3">
        <h1 className="m-0 text-balance font-semibold text-[28px] leading-tight tracking-[-0.025em] sm:text-[34px]">
          Where will it settle?
        </h1>
        <p className="m-0 text-muted-foreground leading-relaxed">
          Each ladder splits one question into yes/no rungs: will the token settle above each strike
          at a fixed time? Every price is a probability, so the ladder reads as a forecast of the
          whole range, settled from on-chain pool data.
        </p>
      </section>
      <Suspense fallback={<LaddersSkeleton />}>
        <Ladders />
      </Suspense>
    </PageShell>
  );
}
