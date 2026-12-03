import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { Suspense } from "react";
import { LadderLive } from "@/components/ladder/ladder-live";
import { LadderRules } from "@/components/ladder/ladder-rules";
import { PageShell } from "@/components/layout/page-shell";
import { Skeleton } from "@/components/ui/notice";
import { WalletButton } from "@/components/wallet/trader";
import type { LadderView } from "@/lib/ladder";
import { formatUtc } from "@/lib/time";
import { getLadderView, getLiveState } from "@/server/ladders";

function question(ladder: LadderView): string {
  const when = formatUtc(ladder.settleTime);
  return ladder.kind === "price"
    ? `Where will ${ladder.assetSymbol} settle on ${when}?`
    : `What will ${ladder.assetSymbol}'s FDV be on ${when}?`;
}

export async function generateMetadata({ params }: PageProps<"/l/[id]">): Promise<Metadata> {
  const { id } = await params;
  await connection();
  const ladder = await getLadderView(id).catch(() => null);
  return ladder
    ? { title: question(ladder), description: `${ladder.rungs.length} yes/no rungs on Prelist.` }
    : { title: "Ladder" };
}

async function Ladder({ params }: { params: PageProps<"/l/[id]">["params"] }) {
  const { id } = await params;
  await connection();
  const ladder = await getLadderView(id);
  if (!ladder) notFound();
  // The page still renders without live prices; the client keeps retrying.
  const initial = await getLiveState(ladder).catch(() => null);

  return (
    <>
      <section className="flex flex-col gap-4">
        <nav aria-label="Breadcrumb" className="flex gap-2 text-muted-foreground text-sm">
          <Link href="/" className="text-inherit">
            Ladders
          </Link>
          <span aria-hidden>/</span>
          <span>{ladder.title}</span>
        </nav>
        <h1 className="m-0 text-balance font-semibold text-[28px] leading-tight tracking-[-0.025em] sm:text-[34px]">
          {question(ladder)}
        </h1>
      </section>
      <LadderLive ladder={ladder} initial={initial} serverNow={Date.now()} />
      <LadderRules ladder={ladder} />
    </>
  );
}

function LadderSkeleton() {
  return (
    <div aria-busy className="flex flex-col gap-6">
      <Skeleton className="h-4 w-40" />
      <Skeleton className="h-10 w-3/4" />
      <div className="flex gap-10">
        <Skeleton className="h-12 w-28" />
        <Skeleton className="h-12 w-28" />
        <Skeleton className="h-12 w-28" />
      </div>
      <div className="flex flex-wrap gap-6">
        <Skeleton className="h-[420px] min-w-0 flex-[999_1_600px] rounded-xl" />
        <Skeleton className="h-[420px] min-w-0 flex-[1_1_340px] rounded-xl" />
      </div>
    </div>
  );
}

export default function LadderPage({ params }: PageProps<"/l/[id]">) {
  return (
    <PageShell wallet={<WalletButton />}>
      <Suspense fallback={<LadderSkeleton />}>
        <Ladder params={params} />
      </Suspense>
    </PageShell>
  );
}
