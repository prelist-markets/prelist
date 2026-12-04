import type { Metadata } from "next";
import Link from "next/link";
import { connection } from "next/server";
import { Suspense } from "react";
import { PageShell } from "@/components/layout/page-shell";
import { Notice, Skeleton } from "@/components/ui/notice";
import { Num } from "@/components/ui/num";
import { Panel } from "@/components/ui/panel";
import { formatSettlementValue } from "@/lib/format";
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
          return (
            <li key={ladder.id} className="border-line border-b last:border-b-0">
              <Link
                href={`/evidence/${ladder.id}`}
                className="flex flex-wrap items-center justify-between gap-x-6 gap-y-1 px-5 py-4 text-foreground text-sm no-underline transition-[background-color] duration-150 ease-out hover:bg-raised"
              >
                <span className="font-medium">
                  {ladder.assetSymbol} on {formatUtc(ladder.settleTime.toISOString())}
                </span>
                <span className="text-muted-foreground">
                  {ladder.status === "review" ? (
                    "Under review"
                  ) : (
                    <>
                      Settled at{" "}
                      <Num value={value} className="text-foreground">
                        {formatSettlementValue(value)}
                      </Num>
                    </>
                  )}
                </span>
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
          Every settlement publishes its inputs: each minute's pool price, the independent
          cross-check, every data request and every resolution transaction. Anyone can recompute the
          result.
        </p>
      </section>
      <Suspense fallback={<Skeleton className="h-64 w-full rounded-xl" />}>
        <Records />
      </Suspense>
    </PageShell>
  );
}
