import { ArrowRight } from "lucide-react";
import Link from "next/link";
import { connection } from "next/server";
import { type ReactNode, Suspense } from "react";
import { Countdown } from "@/components/ladder/countdown";
import { rangeLabel } from "@/components/ladder/distribution";
import { MiniLadder } from "@/components/ladders/mini-ladder";
import { OutcomeStrip } from "@/components/ladders/outcome-strip";
import { type ExplainerRung, RungExplainer } from "@/components/landing/rung-explainer";
import { PageShell } from "@/components/layout/page-shell";
import { buttonVariants } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/notice";
import { Num } from "@/components/ui/num";
import { Panel, PanelHeader } from "@/components/ui/panel";
import { formatChance, formatPercent, formatSettlementValue, formatUsd } from "@/lib/format";
import { formatUtc, formatUtcClock } from "@/lib/time";
import { cn } from "@/lib/utils";
import {
  getLadderList,
  type LadderList,
  type LadderListItem,
  latestSettlement,
  type SettlementSummary,
} from "@/server/home";
import { getReplays } from "@/server/replay";

/** Shown in the explainer when no ladder is trading: clearly labelled, never passed off as live. */
const EXAMPLE_RUNGS: ExplainerRung[] = [
  { strike: 120, yesPrice: 0.92 },
  { strike: 130, yesPrice: 0.74 },
  { strike: 140, yesPrice: 0.48 },
  { strike: 150, yesPrice: 0.23 },
  { strike: 160, yesPrice: 0.08 },
];

export default function LandingPage() {
  return (
    <PageShell className="gap-20 sm:gap-24">
      <Suspense fallback={<LandingSkeleton />}>
        <Landing />
      </Suspense>
    </PageShell>
  );
}

async function Landing() {
  await connection();
  const serverNow = Date.now();
  const list = await getLadderList().catch(() => null);
  const featured = list?.live.find((item) => item.status === "open") ?? null;
  const latest = list ? await latestSettlement(list) : null;
  return (
    <>
      <Hero list={list} featured={featured} serverNow={serverNow} />
      <HowToRead featured={featured} />
      <Lifecycle featured={featured} latest={latest} />
      {list && list.settled.length > 0 ? <TrackRecord list={list} /> : null}
      <Questions />
      <Closing featured={featured} />
    </>
  );
}

function Hero({
  list,
  featured,
  serverNow,
}: {
  list: LadderList | null;
  featured: LadderListItem | null;
  serverNow: number;
}) {
  return (
    <section className="grid items-center gap-10 pt-4 lg:grid-cols-[minmax(0,1.1fr)_minmax(0,0.9fr)] lg:gap-16 lg:pt-10">
      <div className="flex flex-col gap-6">
        <p className="num m-0 text-muted-foreground text-xs uppercase tracking-[0.14em]">
          Price markets on Solana
        </p>
        <h1 className="m-0 text-balance font-semibold text-[40px] leading-[1.05] tracking-[-0.035em] sm:text-[56px]">
          Price any token before it lists.
        </h1>
        <p className="m-0 max-w-[540px] text-[17px] text-muted-foreground leading-relaxed">
          Prelist asks one question at several prices: will the token be above $50? Above $55? Above
          $60? You buy <span className="text-yes">YES</span> or <span className="text-no">NO</span>{" "}
          on each rung. The prices add up to a forecast of where it will settle, and every rung is
          settled from on-chain pool prices, with the evidence published.
        </p>
        <div className="flex flex-wrap gap-3">
          <Link
            href={featured ? `/l/${featured.id}` : "/ladders"}
            className={cn(buttonVariants({ variant: "yes", size: "lg" }), "no-underline")}
          >
            {featured ? "Trade the live ladder" : "See the ladders"}
            <ArrowRight aria-hidden />
          </Link>
          <Link
            href="#how"
            className={cn(buttonVariants({ variant: "secondary", size: "lg" }), "no-underline")}
          >
            How a ladder works
          </Link>
        </div>
        <p className="m-0 text-muted-foreground text-sm">
          Free to try: a test wallet with 1,000 test USDC in one click, and network fees covered.
          {list && list.settledTotal > 0 ? (
            <>
              {" "}
              <Num value={list.settledTotal} className="text-foreground">
                {String(list.settledTotal)}
              </Num>{" "}
              ladders settled so far.
            </>
          ) : null}
        </p>
      </div>
      {featured ? (
        <FeaturedLadder item={featured} serverNow={serverNow} />
      ) : list?.settled[0] ? (
        <SettledCard item={list.settled[0]} />
      ) : null}
    </section>
  );
}

function FeaturedLadder({ item, serverNow }: { item: LadderListItem; serverNow: number }) {
  return (
    <Panel className="overflow-hidden">
      <PanelHeader className="items-center">
        <span className="flex items-center gap-2 font-medium text-sm">
          <span aria-hidden className="relative flex size-2">
            <span className="absolute inline-flex size-full animate-ping rounded-full bg-yes opacity-60 motion-reduce:hidden" />
            <span className="relative inline-flex size-2 rounded-full bg-yes" />
          </span>
          {item.assetSymbol} at {formatUtcClock(item.settleTime)}
        </span>
        <span className="text-muted-foreground text-xs">
          Closes in <Countdown to={item.settleTime} serverNow={serverNow} />
        </span>
      </PanelHeader>
      <div className="flex flex-col gap-3 px-5 py-4">
        <p className="m-0 text-muted-foreground text-xs">
          Chance {item.assetSymbol} settles above each price
        </p>
        <MiniLadder rungs={item.rungs} spot={item.spot} asset={item.assetSymbol} />
      </div>
      <Link
        href={`/l/${item.id}`}
        className="group flex items-center justify-between gap-3 border-line border-t px-5 py-3.5 text-sm no-underline hover:bg-raised"
      >
        <span className="text-muted-foreground">
          {item.likely ? (
            <>
              Most likely <span className="num text-foreground">{rangeLabel(item.likely)}</span>,{" "}
              <span className="num text-foreground">{formatChance(item.likely.probability)}</span>
            </>
          ) : item.outOfOrder ? (
            "Two rungs are priced out of order, so there is no range forecast right now"
          ) : (
            "Live odds load on the ladder"
          )}
        </span>
        <span className="flex items-center gap-1 text-yes">
          Open
          <ArrowRight
            aria-hidden
            className="size-4 transition-transform duration-150 ease-out group-hover:translate-x-0.5"
          />
        </span>
      </Link>
    </Panel>
  );
}

function SettledCard({ item }: { item: LadderListItem }) {
  return (
    <Panel className="flex flex-col gap-4 px-5 py-5">
      <p className="m-0 text-muted-foreground text-xs">Latest settlement</p>
      <p className="m-0 font-medium">
        {item.assetSymbol} on {formatUtc(item.settleTime)} settled at{" "}
        <Num value={item.settlementValue}>{formatSettlementValue(item.settlementValue)}</Num>
      </p>
      <OutcomeStrip rungs={item.rungs} value={item.settlementValue} />
      <Link href={`/evidence/${item.id}`} className="text-sm text-yes">
        See the evidence
      </Link>
    </Panel>
  );
}

function SectionHeading({
  eyebrow,
  title,
  children,
}: {
  eyebrow: string;
  title: string;
  children?: ReactNode;
}) {
  return (
    <div className="flex max-w-[640px] flex-col gap-3">
      <p className="num m-0 text-muted-foreground text-xs uppercase tracking-[0.14em]">{eyebrow}</p>
      <h2 className="m-0 text-balance font-semibold text-[28px] leading-tight tracking-[-0.025em] sm:text-[34px]">
        {title}
      </h2>
      {children ? <p className="m-0 text-muted-foreground leading-relaxed">{children}</p> : null}
    </div>
  );
}

function HowToRead({ featured }: { featured: LadderListItem | null }) {
  const live = featured?.rungs.every((rung) => rung.yesPrice !== null) ?? false;
  const rungs: ExplainerRung[] =
    live && featured
      ? featured.rungs.map((rung) => ({ strike: rung.strike, yesPrice: rung.yesPrice as number }))
      : EXAMPLE_RUNGS;
  return (
    <section id="how" className="flex scroll-mt-8 flex-col gap-8">
      <SectionHeading eyebrow="How to read it" title="Every price is a probability">
        A share pays $1 if it is right and nothing if it is wrong, so a YES share at 62¢ means
        traders put about a 62% chance on that outcome.{" "}
        {live ? "These are the live prices on today's ladder." : "This is an example ladder."}
      </SectionHeading>
      <Panel className="px-5 py-6 sm:px-8 sm:py-8">
        <RungExplainer
          asset={live && featured ? featured.assetSymbol : "TOKEN"}
          when={live && featured ? formatUtc(featured.settleTime) : "the settlement time"}
          rungs={rungs}
        />
      </Panel>
    </section>
  );
}

function Lifecycle({
  featured,
  latest,
}: {
  featured: LadderListItem | null;
  latest: SettlementSummary | null;
}) {
  const steps: { title: string; body: string; fact: ReactNode }[] = [
    {
      title: "A ladder opens",
      body: "The keeper opens a daily ladder: several strikes around today's price, each its own yes/no market, seeded with liquidity so there is always a price.",
      fact: featured ? (
        <>
          Today: <Num value={featured.rungs.length}>{String(featured.rungs.length)}</Num> rungs,{" "}
          <Num value={featured.liquidityUsdc}>{formatUsd(featured.liquidityUsdc)}</Num> seeded
        </>
      ) : (
        "A new SOL ladder every day"
      ),
    },
    {
      title: "People trade",
      body: "Anyone buys or sells YES and NO on any rung against an automated pool. Prices move with demand, so the ladder keeps updating its forecast.",
      fact: "No SOL needed: network fees are covered",
    },
    {
      title: "The window closes",
      body: "At the close, the settlement value is the average of the last five one-minute prices on the token's main pool, cross-checked against Pyth's price feed.",
      fact: latest?.windowMinutes ? (
        <>
          Last one:{" "}
          <Num value={latest.minutesWithTrades}>
            {`${latest.minutesWithTrades} of ${latest.windowMinutes}`}
          </Num>{" "}
          minutes traded
          {latest.pythGapPct !== null ? (
            <>
              , Pyth gap <Num value={latest.pythGapPct}>{formatPercent(latest.pythGapPct)}</Num>
            </>
          ) : null}
        </>
      ) : (
        "A gap over 0.5% to Pyth holds it for review"
      ),
    },
    {
      title: "Rungs pay out",
      body: "Each rung resolves on Solana. Rungs below the value pay YES, the rest pay NO; winners claim $1 a share. Every input is published as evidence.",
      fact: latest ? (
        <Link href={`/evidence/${latest.ladderId}`} className="text-inherit">
          Last one: {latest.assetSymbol}{" "}
          <Num value={latest.value}>{formatSettlementValue(latest.value)}</Num>, {latest.yesCount}{" "}
          YES, {latest.noCount} NO
        </Link>
      ) : (
        "Winning shares pay $1 each"
      ),
    },
  ];
  return (
    <section className="flex flex-col gap-10">
      <SectionHeading
        eyebrow="What happens"
        title="From open to paid, with nobody deciding by hand"
      >
        The rules are fixed when a ladder opens. A keeper service follows them and Solana enforces
        the timing: no rung can resolve before its close.
      </SectionHeading>
      <ol className="m-0 grid list-none gap-0 p-0 md:grid-cols-4">
        {steps.map((step, i) => (
          <li
            key={step.title}
            className="relative flex flex-col gap-3 border-line border-l py-2 pl-6 md:border-t md:border-l-0 md:pt-6 md:pr-6 md:pl-0"
          >
            <span
              aria-hidden
              className="-left-[5px] md:-top-[5px] absolute top-3 size-2.5 rounded-full border-2 border-background bg-yes md:left-0"
            />
            <span className="num text-muted-foreground text-xs">0{i + 1}</span>
            <h3 className="m-0 font-semibold text-base">{step.title}</h3>
            <p className="m-0 text-muted-foreground text-sm leading-relaxed">{step.body}</p>
            <p className="m-0 mt-auto pt-1 text-foreground text-xs">{step.fact}</p>
          </li>
        ))}
      </ol>
    </section>
  );
}

function TrackRecord({ list }: { list: LadderList }) {
  const replays = getReplays();
  const shown = list.settled.slice(0, 5);
  return (
    <section className="flex flex-col gap-8">
      <SectionHeading eyebrow="Track record" title="Settled in public">
        Each bar is one ladder: <span className="text-yes">YES</span> rungs below where the price
        settled, <span className="text-no">NO</span> above it. Open any one to check the minutes,
        the pools and the transactions.
      </SectionHeading>
      <div className="grid gap-6 lg:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]">
        <Panel className="overflow-hidden">
          <PanelHeader>
            <h3 className="m-0 font-semibold text-base">Latest ladders</h3>
            <Link href="/evidence" className="text-xs text-yes">
              All evidence
            </Link>
          </PanelHeader>
          {shown.map((item) => (
            <Link
              key={item.id}
              href={`/evidence/${item.id}`}
              className="grid grid-cols-1 items-center gap-3 border-line border-b px-5 py-4 text-foreground text-sm no-underline last:border-b-0 hover:bg-raised sm:grid-cols-[minmax(0,0.9fr)_minmax(0,1.4fr)]"
            >
              <span className="flex flex-col gap-0.5">
                <span className="font-medium">
                  {item.assetSymbol} on {formatUtc(item.settleTime)}
                </span>
                <span className="text-muted-foreground text-xs">
                  {item.rungs.filter((r) => r.outcome === "YES").length} YES,{" "}
                  {item.rungs.filter((r) => r.outcome === "NO").length} NO
                </span>
              </span>
              <OutcomeStrip rungs={item.rungs} value={item.settlementValue} />
            </Link>
          ))}
        </Panel>
        <Panel className="flex flex-col gap-6 px-5 py-5">
          <div className="flex flex-col gap-1">
            <span className="text-muted-foreground text-xs">Ladders settled</span>
            <Num value={list.settledTotal} className="text-[34px] leading-tight">
              {String(list.settledTotal)}
            </Num>
          </div>
          <div className="flex flex-col gap-2 border-line border-t pt-5">
            <span className="text-muted-foreground text-xs">Launch replays</span>
            <p className="m-0 text-sm leading-relaxed">
              The settlement engine run on{" "}
              <Num value={replays.results.length}>{String(replays.results.length)}</Num> past Solana
              launches, from JTO to MET.{" "}
              <Num value={replays.results.filter((r) => r.status === "settled").length}>
                {String(replays.results.filter((r) => r.status === "settled").length)}
              </Num>{" "}
              settle; the rest are held for review, as the live rules would.
            </p>
            <Link href="/replay" className="text-sm text-yes">
              See the replays
            </Link>
          </div>
        </Panel>
      </div>
    </section>
  );
}

const QUESTIONS: { q: string; a: ReactNode }[] = [
  {
    q: "What is a ladder?",
    a: "One question asked at several prices. Each price is a rung: a yes/no market on whether the token settles above it at a set time. Read together, the rungs show how likely every price range is.",
  },
  {
    q: "Is this real money?",
    a: "Not yet. Prelist runs on Solana devnet with test USDC, which is free. Click Connect wallet and start with a test wallet holding 1,000 test USDC, or use Phantom, Solflare or Backpack on devnet.",
  },
  {
    q: "Who decides the result?",
    a: "No one by hand. The rules are fixed when the ladder opens. At the close, a keeper reads one-minute prices from the token's main on-chain pool through the CoinGecko API, averages them, compares the result with Pyth, and resolves each rung on Solana. If the data is thin or Pyth disagrees by more than 0.5%, the ladder is held for review instead.",
  },
  {
    q: "What does pricing a token before it lists mean?",
    a: "A launch ladder asks what a new token's fully diluted value will be after its first day of trading, before it trades at all. The replays show how past launches such as JTO and TRUMP would have settled. Daily SOL ladders run today so the whole flow can be used and checked.",
  },
  {
    q: "Can I sell before the close?",
    a: "Yes. Any time before the close you can sell shares back to the rung's pool at its current price. After the close, winning shares are claimed from Portfolio.",
  },
];

function Questions() {
  return (
    <section className="grid gap-8 lg:grid-cols-[minmax(0,0.8fr)_minmax(0,1.2fr)] lg:gap-16">
      <SectionHeading eyebrow="New here" title="Questions people ask first">
        The full contract is in the{" "}
        <Link href="/rules" className="text-yes">
          market rules
        </Link>
        .
      </SectionHeading>
      <div className="flex flex-col border-line border-t">
        {QUESTIONS.map(({ q, a }) => (
          <details key={q} className="group border-line border-b">
            <summary className="flex cursor-pointer list-none items-center justify-between gap-4 py-4 font-medium [&::-webkit-details-marker]:hidden">
              {q}
              <span
                aria-hidden
                className="num text-muted-foreground transition-transform duration-200 ease-out group-open:rotate-45"
              >
                +
              </span>
            </summary>
            <p className="m-0 pb-5 text-muted-foreground text-sm leading-relaxed">{a}</p>
          </details>
        ))}
      </div>
    </section>
  );
}

function Closing({ featured }: { featured: LadderListItem | null }) {
  return (
    <section className="flex flex-col items-start gap-5 border-line border-t pt-12 sm:flex-row sm:items-center sm:justify-between">
      <p className="m-0 max-w-[520px] text-balance font-semibold text-[24px] leading-tight tracking-[-0.02em]">
        Make a forecast with test USDC. It takes a minute.
      </p>
      <Link
        href={featured ? `/l/${featured.id}` : "/ladders"}
        className={cn(buttonVariants({ variant: "yes", size: "lg" }), "no-underline")}
      >
        {featured ? "Trade the live ladder" : "See the ladders"}
        <ArrowRight aria-hidden />
      </Link>
    </section>
  );
}

function LandingSkeleton() {
  return (
    <div aria-busy className="grid gap-10 pt-10 lg:grid-cols-[1.1fr_0.9fr]">
      <div className="flex flex-col gap-4">
        <Skeleton className="h-4 w-40" />
        <Skeleton className="h-28 w-full" />
        <Skeleton className="h-20 w-4/5" />
      </div>
      <Skeleton className="h-80 w-full rounded-xl" />
    </div>
  );
}
