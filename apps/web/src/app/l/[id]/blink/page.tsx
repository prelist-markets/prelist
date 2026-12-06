import type { Metadata } from "next";
import { headers } from "next/headers";
import Link from "next/link";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { Suspense } from "react";
import { BlinkPreview } from "@/components/blink/blink-preview";
import { ShareLinks } from "@/components/blink/share-links";
import { PageShell } from "@/components/layout/page-shell";
import { Skeleton } from "@/components/ui/notice";
import { ladderQuestion } from "@/lib/ladder";
import { getLadderView } from "@/server/ladders";

export const metadata: Metadata = { title: "Blink" };

async function origin(): Promise<string> {
  const list = await headers();
  const host = list.get("x-forwarded-host") ?? list.get("host") ?? "localhost:3000";
  const protocol =
    list.get("x-forwarded-proto") ?? (host.startsWith("localhost") ? "http" : "https");
  return `${protocol}://${host}`;
}

async function BlinkPage({ params }: { params: PageProps<"/l/[id]/blink">["params"] }) {
  const { id } = await params;
  await connection();
  const ladder = await getLadderView(id);
  if (!ladder) notFound();
  const base = await origin();
  const apiUrl = `${base}/api/actions/ladder/${ladder.id}`;

  return (
    <>
      <section className="flex flex-col gap-3">
        <nav aria-label="Breadcrumb" className="flex gap-2 text-muted-foreground text-sm">
          <Link href="/ladders" className="text-inherit">
            Ladders
          </Link>
          <span aria-hidden>/</span>
          <Link href={`/l/${ladder.id}`} className="text-inherit">
            {ladder.title}
          </Link>
          <span aria-hidden>/</span>
          <span>Blink</span>
        </nav>
        <h1 className="m-0 text-balance font-semibold text-[28px] leading-tight tracking-[-0.025em]">
          {ladderQuestion(ladder)}
        </h1>
        <p className="m-0 max-w-[60ch] text-muted-foreground">
          A blink turns a link into a card people can trade from, in any feed or wallet that
          supports Solana Actions. This is the card, live on devnet.
        </p>
      </section>
      <div className="flex flex-wrap items-start gap-8">
        <div className="w-full max-w-[440px]">
          <BlinkPreview apiUrl={apiUrl} />
        </div>
        <div className="min-w-0 flex-[1_1_300px]">
          <ShareLinks
            pageUrl={`${base}/l/${ladder.id}`}
            actionUrl={apiUrl}
            question={ladderQuestion(ladder)}
          />
        </div>
      </div>
    </>
  );
}

export default function Page({ params }: PageProps<"/l/[id]/blink">) {
  return (
    <PageShell>
      <Suspense fallback={<Skeleton className="h-[560px] w-full max-w-[440px] rounded-2xl" />}>
        <BlinkPage params={params} />
      </Suspense>
    </PageShell>
  );
}
