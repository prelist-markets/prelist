import type { Metadata } from "next";
import Link from "next/link";
import { connection } from "next/server";
import { Suspense } from "react";
import { OutcomeStrip } from "@/components/ladders/outcome-strip";
import { PageShell } from "@/components/layout/page-shell";
import { Notice, Skeleton } from "@/components/ui/notice";
import { Panel } from "@/components/ui/panel";
import { formatPercent } from "@/lib/format";
import { formatUtc } from "@/lib/time";
import { getEvidenceView, listSettled } from "@/server/evidence";

export const metadata: Metadata = {
  title: "Evidence",
  description: "The published record behind every Prelist settlement.",
};

async function Records() {
  await connection();
  const ladders = await listSettled().catch(() => null);
  if (!ladders) {
    return <Notice title="Records are unavailable right now">Reload in a moment.</Notice>;
  }
  if (ladders.length === 0) {
    return (
      <Panel className="p-6 text-muted-foreground text-sm">
        No ladder has settled yet. Each record appears here the moment its ladder settles.
      </Panel>
    );
  }
  const views = await Promise.all(
    ladders.map((ladder) => getEvidenceView(ladder.id).catch(() => null)),
  );
  return (
    <Panel className="overflow-hidden">
      <ol className="m-0 list-none p-0">
        {ladders.map((ladder, i) => {
          const view = views[i];
          const value = view?.record.value?.usd ?? null;
          const gap = view?.record.checks.crossCheckDiffPct;
          const rungs = [...(view?.record.rungs ?? [])].sort((a, b) => a.strike - b.strike);
          return (
            <li key={ladder.id} className="border-line border-b last:border-b-0">
              <Link
                href={`/evidence/${ladder.id}`}
                className="grid grid-cols-1 items-center gap-3 px-5 py-4 text-foreground text-sm no-underline transition-[background-color] duration-150 ease-out hover:bg-raised md:grid-cols-[minmax(0,1fr)_minmax(0,1.3fr)] md:gap-8"
              >
                <span className="flex flex-col gap-0.5">
                  <span className="font-medium">
                    {ladder.assetSymbol} on {formatUtc(ladder.settleTime.toISOString())}
                  </span>
                  <span className="num text-muted-foreground text-xs">
                    {ladder.status === "review"
                      ? "Under review"
                      : gap !== null && gap !== undefined
                        ? `Pyth gap ${formatPercent(gap)}`
                        : "No cross-check"}
                  </span>
                </span>
                {rungs.length > 0 ? <OutcomeStrip rungs={rungs} value={value} /> : <span />}
              </Link>
            </li>
          );
        })}
      </ol>
    </Panel>
  );
}

export default function EvidenceIndexPage() {
  return (
    <PageShell>
      <section className="flex max-w-[680px] flex-col gap-3">
        <h1 className="m-0 font-semibold text-[28px] leading-tight tracking-[-0.025em] sm:text-[34px]">
          Evidence
        </h1>
        <p className="m-0 text-muted-foreground leading-relaxed">
          Every settlement's inputs, checks and transactions, published so anyone can recompute it.
        </p>
      </section>
      <Suspense fallback={<Skeleton className="h-64 w-full rounded-xl" />}>
        <Records />
      </Suspense>
    </PageShell>
  );
}
