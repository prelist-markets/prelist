import type { Metadata } from "next";
import Link from "next/link";
import { SourceNote } from "@/components/layout/data-attribution";
import { PageShell } from "@/components/layout/page-shell";
import { Num } from "@/components/ui/num";
import { Panel, PanelHeader } from "@/components/ui/panel";
import { Stat, StatList } from "@/components/ui/stat";
import { formatStrike } from "@/lib/format";
import { STATUS_LABELS } from "@/lib/replay";
import { formatUtcDated } from "@/lib/time";
import { cn } from "@/lib/utils";
import { getReplays, replaySlug } from "@/server/replay";

export const metadata: Metadata = {
  title: "Launch replays",
  description:
    "Prelist's launch settlement engine run on past Solana launches, from recorded CoinGecko pool data.",
};

const GRID =
  "grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 gap-y-1 sm:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)_minmax(0,1fr)_minmax(0,1.4fr)]";

function recordedOn(iso: string): string {
  return new Date(iso).toLocaleDateString("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  });
}

export default function ReplayIndexPage() {
  const { results, ladders, brier, rungCount } = getReplays();
  const settled = results.filter((r) => r.status === "settled").length;
  const recordedAt = results[0]?.recordedAt;

  return (
    <PageShell>
      <section className="flex max-w-[720px] flex-col gap-3">
        <h1 className="m-0 font-semibold text-[28px] leading-tight tracking-[-0.025em] sm:text-[34px]">
          Launch replays
        </h1>
        <p className="m-0 text-muted-foreground leading-relaxed">
          The launch settlement engine, run on {results.length} past Solana launches. Each replay
          finds the launch, picks the pool, computes the 30-minute TWAP and the day-one FDV, then
          resolves the ladder Prelist would have opened, built only from launches that had already
          settled. Nothing here traded; these are not markets.
        </p>
      </section>

      <StatList aria-label="Replay summary">
        <Stat label="Launches">{results.length}</Stat>
        <Stat label="Settled">{settled}</Stat>
        <Stat label="Held for review">{results.length - settled}</Stat>
        <Stat label={`Brier score, ${rungCount} rungs`}>
          <Num value={brier}>{brier === null ? "—" : brier.toFixed(3)}</Num>
        </Stat>
      </StatList>

      <Panel className="overflow-hidden">
        <div
          className={cn(
            GRID,
            "hidden border-line border-b px-5 py-2.5 text-muted-foreground text-xs sm:grid",
          )}
        >
          <span>Launch</span>
          <span>First trade</span>
          <span className="text-right">Day-one FDV</span>
          <span className="text-right">Ladder</span>
        </div>
        <ol className="m-0 list-none p-0">
          {results.map((r) => {
            const ladder = ladders.get(r.mint);
            const yes = ladder?.rungs.filter((rung) => rung.outcome === "YES").length ?? 0;
            return (
              <li key={r.mint} className="border-line border-b last:border-b-0">
                <Link
                  href={`/replay/${replaySlug(r.symbol)}`}
                  className={cn(
                    GRID,
                    "px-5 py-3.5 text-foreground text-sm no-underline transition-[background-color] duration-150 ease-out hover:bg-raised",
                  )}
                >
                  <span className="flex min-w-0 flex-col">
                    <span className="font-medium">{r.symbol}</span>
                    <span className="truncate text-muted-foreground text-xs">{r.name}</span>
                  </span>
                  <span className="num order-3 col-span-2 text-muted-foreground text-xs sm:order-none sm:col-span-1 sm:text-sm">
                    {formatUtcDated(new Date(r.launchTime * 1000).toISOString())}
                  </span>
                  <span className="num text-right">
                    {r.fdv === null ? (
                      <span className="text-muted-foreground">—</span>
                    ) : (
                      <Num value={r.fdv}>{formatStrike(r.fdv, "fdv")}</Num>
                    )}
                  </span>
                  <span className="order-4 col-span-2 text-muted-foreground text-xs sm:order-none sm:col-span-1 sm:text-right sm:text-sm">
                    {r.status !== "settled"
                      ? STATUS_LABELS[r.status]
                      : ladder
                        ? `${yes} of ${ladder.rungs.length} rungs YES`
                        : "Too early for a ladder"}
                  </span>
                </Link>
              </li>
            );
          })}
        </ol>
      </Panel>

      <Panel>
        <PanelHeader>
          <h2 className="m-0 font-semibold text-base">How a replay differs from a live ladder</h2>
        </PanelHeader>
        <ul className="m-0 flex list-disc flex-col gap-2.5 py-5 pr-5 pl-10 text-muted-foreground text-sm leading-relaxed">
          <li>
            <span className="text-foreground">Launch time</span> is the first hour with a trade in a
            trusted pool. A live launch ladder uses the announced time; pools are often created days
            before trading opens.
          </li>
          <li>
            <span className="text-foreground">The pool</span> is the trusted pool that traded in the
            most minutes of the window. Live settlement uses the deepest pool at that moment, but
            past liquidity isn't available.
          </li>
          <li>
            <span className="text-foreground">Supply</span> is read today, as the comparable-launch
            model already does (rules section 7).
          </li>
          <li>
            <span className="text-foreground">Starting odds</span> come from the day-one FDVs of
            replayed launches that had settled before this one launched, so no replay uses
            hindsight. The Brier score compares those odds with outcomes: lower is better, and
            always guessing 50% scores 0.25.
          </li>
          <li>
            <span className="text-foreground">Everything else</span> is the live engine: minute
            closes in the pool's own quote, carry-forward, the 50% coverage rule and the review hold
            when no recomputable price exists.
          </li>
        </ul>
      </Panel>

      <SourceNote>
        Pool data recorded{recordedAt ? ` on ${recordedOn(recordedAt)}` : ""}; the engine runs on
        that record each time this page renders.
      </SourceNote>
    </PageShell>
  );
}
