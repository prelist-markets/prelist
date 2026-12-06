import { ArrowRight } from "lucide-react";
import Link from "next/link";
import { connection } from "next/server";
import { type ReactNode, Suspense } from "react";
import { LiveForecast } from "@/components/charts/live-forecast";
import { Countdown } from "@/components/ladder/countdown";
import { rangeLabel } from "@/components/ladder/distribution";
import { OutcomeStrip } from "@/components/ladders/outcome-strip";
import { type ExplainerRung, RungExplainer } from "@/components/landing/rung-explainer";
import { PageShell } from "@/components/layout/page-shell";
import { buttonVariants } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/notice";
import { Num } from "@/components/ui/num";
import { Panel, PanelHeader } from "@/components/ui/panel";
import type { ForecastPoint } from "@/lib/forecast";
import { formatChance, formatPercent, formatSettlementValue, formatUsd } from "@/lib/format";
import { strikeFormat } from "@/lib/ladder";
import { formatUtc, formatUtcClock } from "@/lib/time";
import { cn } from "@/lib/utils";
import { getForecastHistory } from "@/server/forecast";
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
    <PageShell className="gap-24 sm:gap-32">
      <Suspense fallback={<LandingSkeleton />}>
        <Landing />
      </Suspense>
    </PageShell>
  );
}

/**
 * One question per screen: what Prelist is (hero, with a live launch ladder as proof), what the
 * market thinks right now (the forecast chart), how to read a rung, how it settles, whether it
 * has worked, and the questions people ask first.
 */
async function Landing() {
  await connection();
  const serverNow = Date.now();
  const list = await getLadderList().catch(() => null);
  const open = (kind: LadderListItem["kind"]) =>
    list?.live.find((item) => item.status === "open" && item.kind === kind) ?? null;
  const launch = open("launch");
  const price = open("price");
  const [latest, history] = await Promise.all([
    list ? latestSettlement(list) : null,
    price ? getForecastHistory(price).catch(() => []) : [],
  ]);
  // The hero leads with a launch, which is the promise in the headline; a price ladder stands
  // in when no launch is trading.
  const heroItem = launch ?? price;
  return (
    <>
      <Hero item={heroItem} settled={list?.settled[0] ?? null} serverNow={serverNow} />
      {price ? <ForecastSection item={price} history={history} serverNow={serverNow} /> : null}
      <HowToRead featured={price} />
      <Lifecycle featured={price} latest={latest} />
      {list && list.settled.length > 0 ? <TrackRecord list={list} /> : null}
      <Questions />
      <Closing item={heroItem} />
    </>
  );
}

function Hero({
  item,
  settled,
  serverNow,
}: {
  item: LadderListItem | null;
  settled: LadderListItem | null;
  serverNow: number;
}) {
  return (
    // Fills the first screen on desktop so the next section starts on scroll.
    <section className="grid items-center gap-12 pt-6 lg:min-h-[calc(100svh-10rem)] lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] lg:gap-20 lg:pt-0">
      <div className="flex flex-col gap-7">
        <h1 className="m-0 text-balance font-semibold text-[44px] leading-[1.02] tracking-[-0.038em] sm:text-[64px]">
          Price any token before it lists.
        </h1>
        <p className="m-0 max-w-[30rem] text-[18px] text-muted-foreground leading-relaxed">
          Each ladder asks one question at several prices. Buy <span className="text-yes">YES</span>{" "}
          or <span className="text-no">NO</span> on any rung: together the prices are a live
          forecast, and on-chain data settles them.
        </p>
        <div className="flex flex-wrap items-center gap-3">
          <Link
            href={item ? `/l/${item.id}` : "/ladders"}
            className={cn(buttonVariants({ variant: "yes", size: "lg" }), "no-underline")}
          >
            {item?.kind === "launch"
              ? `Trade the ${item.assetSymbol} launch`
              : item
                ? "Trade the live ladder"
                : "See the ladders"}
            <ArrowRight aria-hidden />
          </Link>
          <Link
            href="#how"
            className={cn(buttonVariants({ variant: "ghost", size: "lg" }), "no-underline")}
          >
            How it works
          </Link>
        </div>
        <p className="m-0 text-muted-foreground text-sm">
          Solana devnet · free test USDC · fees covered
        </p>
      </div>
      {item ? (
        <HeroLadder item={item} serverNow={serverNow} />
      ) : settled ? (
        <SettledCard item={settled} />
      ) : null}
    </section>
  );
}

/**
 * The live ladder beside the headline. Its rungs fill in once on load, the page's one authored
 * moment; reduced motion shows them filled.
 */
function HeroLadder({ item, serverNow }: { item: LadderListItem; serverNow: number }) {
  const fmt = strikeFormat(item.kind);
  const launch = item.launch;
  const rungs = [...item.rungs].reverse();
  const sale = launch?.saleFdvUsd ?? null;
  return (
    <Panel className="overflow-hidden shadow-[0_24px_60px_-28px_rgb(0_0_0/0.55)]">
      <PanelHeader className="items-center">
        <span className="flex min-w-0 flex-col gap-0.5">
          <span className="flex items-center gap-2 font-medium text-sm">
            <span aria-hidden className="relative flex size-2">
              <span className="absolute inline-flex size-full animate-ping rounded-full bg-yes opacity-60 motion-reduce:hidden" />
              <span className="relative inline-flex size-2 rounded-full bg-yes" />
            </span>
            {item.kind === "launch"
              ? `${item.assetSymbol} FDV a day after launch`
              : `${item.assetSymbol} at ${formatUtcClock(item.settleTime)}`}
          </span>
          {launch ? (
            <span className="pl-4 text-muted-foreground text-xs">
              Launches {formatUtc(launch.launchTime).split(",")[0]} · not trading yet
            </span>
          ) : null}
        </span>
        <span className="text-muted-foreground text-xs">
          Closes in <Countdown to={item.settleTime} serverNow={serverNow} />
        </span>
      </PanelHeader>
      <ol
        className="m-0 flex list-none flex-col gap-0.5 px-5 py-4"
        aria-label="Chance of ending above each strike, highest strike first"
      >
        {rungs.map((rung, i) => {
          const p = rung.yesPrice;
          // The sale price marks its rung when it is one, else sits between the rungs around it.
          const saleRung = sale !== null && rung.strike === sale;
          const saleHere =
            sale !== null &&
            !rungs.some((r) => r.strike === sale) &&
            rung.strike > sale &&
            (rungs[i + 1]?.strike ?? 0) < sale;
          return (
            <li key={rung.strike} className="flex flex-col">
              <div className="grid grid-cols-[96px_minmax(0,1fr)_44px] items-center gap-4 py-2 text-sm">
                <span className="num flex items-center gap-1.5 text-muted-foreground">
                  {fmt.strike(rung.strike)}
                  {saleRung ? (
                    <span className="rounded border border-line-strong px-1 text-[10px] leading-4">
                      sale
                    </span>
                  ) : null}
                </span>
                <span className="relative h-2.5 overflow-hidden rounded-full bg-track">
                  {p !== null ? (
                    <span
                      className={cn(
                        "absolute inset-y-0 left-0 origin-left rounded-full bg-yes motion-safe:animate-[rung-fill_900ms_cubic-bezier(0.22,1,0.36,1)_both]",
                        p < 0.5 && "opacity-60",
                      )}
                      style={{
                        width: `${Math.max(2, p * 100)}%`,
                        animationDelay: `${120 + i * 70}ms`,
                      }}
                    />
                  ) : null}
                </span>
                <span className="num text-right">{formatChance(p)}</span>
              </div>
              {saleHere ? (
                <span className="flex items-center gap-2 py-0.5 text-[11px] text-muted-foreground">
                  <span
                    aria-hidden
                    className="h-0 flex-1 border-line-strong border-t border-dashed"
                  />
                  <span className="num">Sale price {fmt.strike(sale)}</span>
                  <span
                    aria-hidden
                    className="h-0 flex-1 border-line-strong border-t border-dashed"
                  />
                </span>
              ) : null}
            </li>
          );
        })}
      </ol>
      <Link
        href={`/l/${item.id}`}
        className="group flex items-center justify-between gap-3 border-line border-t px-5 py-3.5 text-sm no-underline hover:bg-raised"
      >
        <span className="text-muted-foreground">
          {item.likely ? (
            <>
              Most likely{" "}
              <span className="num text-foreground">
                {rangeLabel(item.likely, strikeFormat(item.kind))}
              </span>
              , <span className="num text-foreground">{formatChance(item.likely.probability)}</span>
            </>
          ) : (
            "Chance of ending above each strike"
          )}
        </span>
        <span className="flex items-center gap-1 text-yes">
          Trade
          <ArrowRight
            aria-hidden
            className="size-4 transition-transform duration-150 ease-out group-hover:translate-x-0.5"
          />
        </span>
      </Link>
    </Panel>
  );
}

/** What the market thinks right now, drawn over time: the reason a ladder is worth watching. */
function ForecastSection({
  item,
  history,
  serverNow,
}: {
  item: LadderListItem;
  history: ForecastPoint[];
  serverNow: number;
}) {
  return (
    <section className="flex flex-col gap-8">
      <SectionHeading title="A forecast that moves with every trade">
        The line is where traders think {item.assetSymbol} settles; the band holds half their
        weight. Gridlines are the ladder's own strikes.
      </SectionHeading>
      <Panel className="overflow-hidden">
        <PanelHeader className="items-center">
          <span className="flex items-center gap-2 font-medium text-sm">
            <span aria-hidden className="relative flex size-2">
              <span className="absolute inline-flex size-full animate-ping rounded-full bg-yes opacity-60 motion-reduce:hidden" />
              <span className="relative inline-flex size-2 rounded-full bg-yes" />
            </span>
            {item.assetSymbol} at {formatUtc(item.settleTime)}
          </span>
          <span className="flex items-center gap-4 text-xs">
            <span className="text-muted-foreground">
              Closes in <Countdown to={item.settleTime} serverNow={serverNow} />
            </span>
            <Link href={`/l/${item.id}`} className="flex items-center gap-1 text-yes">
              Open ladder <ArrowRight aria-hidden className="size-3.5" />
            </Link>
          </span>
        </PanelHeader>
        <div className="px-4 py-5 sm:px-6">
          <LiveForecast ladder={item} history={history} tradable height={300} />
        </div>
      </Panel>
    </section>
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

function SectionHeading({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div className="flex max-w-[640px] flex-col gap-3">
      <h2 className="m-0 text-balance font-semibold text-[30px] leading-tight tracking-[-0.03em] sm:text-[38px]">
        {title}
      </h2>
      {children ? (
        <p className="m-0 text-[17px] text-muted-foreground leading-relaxed">{children}</p>
      ) : null}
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
      <SectionHeading title="Every price is a probability">
        A winning share pays $1, so 62¢ means about a 62% chance.{" "}
        {live ? "Try it on today's ladder." : "Try it on an example ladder."}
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
      body: "Strikes around the expected value, each its own yes/no market.",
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
      body: "Buy or sell YES and NO on any rung until the close.",
      fact: "No SOL needed: network fees are covered",
    },
    {
      title: "The window closes",
      body: "The last minutes of pool prices are averaged and cross-checked.",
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
      body: "Rungs resolve on Solana. Winning shares pay $1.",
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
      <SectionHeading title="From open to paid, with nobody deciding by hand">
        Fixed rules, run by a keeper and enforced on Solana.
      </SectionHeading>
      <ol className="m-0 grid list-none gap-0 p-0 md:grid-cols-4">
        {steps.map((step) => (
          <li
            key={step.title}
            className="relative flex flex-col gap-3 border-line border-l py-2 pl-6 md:border-t md:border-l-0 md:pt-6 md:pr-6 md:pl-0"
          >
            <span
              aria-hidden
              className="-left-[5px] md:-top-[5px] absolute top-3 size-2.5 rounded-full border-2 border-background bg-yes md:left-0"
            />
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
      <SectionHeading title="Settled in public">
        <span className="text-yes">YES</span> below the settled price,{" "}
        <span className="text-no">NO</span> above. Every input is published.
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
              <Num value={replays.results.length}>{String(replays.results.length)}</Num> past Solana
              launches, JTO to MET, run through the settlement engine.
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
    a: "One question asked at several prices. Each price is a rung: a yes/no market on whether the value ends above it.",
  },
  {
    q: "Is this real money?",
    a: "No. Prelist runs on Solana devnet with free test USDC. Connect wallet gives you a test wallet with 1,000 test USDC.",
  },
  {
    q: "Who decides the result?",
    a: "No one by hand. Fixed rules settle from on-chain pool prices, and every input is published with the result. Anything unclear is held for review.",
  },
  {
    q: "How can a token be priced before it trades?",
    a: "A launch ladder asks what the token's FDV will be a day after launch, and trades until then. The replays show how past launches would have settled.",
  },
  {
    q: "Can I sell before the close?",
    a: "Yes, back to the rung's pool at its current price. After the close, claim winnings from Portfolio.",
  },
];

function Questions() {
  return (
    <section className="grid gap-8 lg:grid-cols-[minmax(0,0.8fr)_minmax(0,1.2fr)] lg:gap-16">
      <SectionHeading title="Questions people ask first">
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

function Closing({ item }: { item: LadderListItem | null }) {
  return (
    <section className="flex flex-col items-start gap-5 border-line border-t pt-12 sm:flex-row sm:items-center sm:justify-between">
      <p className="m-0 max-w-[520px] text-balance font-semibold text-[26px] leading-tight tracking-[-0.025em]">
        Make a forecast with test USDC. It takes a minute.
      </p>
      <Link
        href={item ? `/l/${item.id}` : "/ladders"}
        className={cn(buttonVariants({ variant: "yes", size: "lg" }), "no-underline")}
      >
        {item ? "Start trading" : "See the ladders"}
        <ArrowRight aria-hidden />
      </Link>
    </section>
  );
}

function LandingSkeleton() {
  return (
    <div aria-busy className="grid gap-10 pt-10 lg:grid-cols-2">
      <div className="flex flex-col gap-4">
        <Skeleton className="h-32 w-full" />
        <Skeleton className="h-16 w-4/5" />
      </div>
      <Skeleton className="h-80 w-full rounded-xl" />
    </div>
  );
}
