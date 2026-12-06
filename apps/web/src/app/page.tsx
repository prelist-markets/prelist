import { ArrowRight } from "lucide-react";
import Link from "next/link";
import { connection } from "next/server";
import { type ReactNode, Suspense } from "react";
import { LiveForecast } from "@/components/charts/live-forecast";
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
import type { ForecastPoint } from "@/lib/forecast";
import { formatChance, formatPercent, formatSettlementValue, formatUsd } from "@/lib/format";
import { ladderSubject, strikeFormat } from "@/lib/ladder";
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
  // The hero and explainer use a price ladder; an open launch ladder gets its own section.
  const featured =
    list?.live.find((item) => item.status === "open" && item.kind === "price") ?? null;
  const launch =
    list?.live.find((item) => item.status === "open" && item.kind === "launch") ?? null;
  const [latest, history] = await Promise.all([
    list ? latestSettlement(list) : null,
    featured ? getForecastHistory(featured).catch(() => []) : [],
  ]);
  return (
    <>
      <Hero list={list} featured={featured} history={history} serverNow={serverNow} />
      {launch ? <LaunchSection item={launch} serverNow={serverNow} /> : null}
      <HowToRead featured={featured} />
      <Lifecycle featured={featured} latest={latest} />
      {list && list.settled.length > 0 ? <TrackRecord list={list} /> : null}
      <Questions />
      <Closing featured={featured} />
    </>
  );
}

/** Hero copy rises in once, line by line; reduced motion shows it at once. */
const RISE = "motion-safe:animate-[rise_600ms_cubic-bezier(0.2,0.7,0.2,1)_both]";

function Hero({
  list,
  featured,
  history,
  serverNow,
}: {
  list: LadderList | null;
  featured: LadderListItem | null;
  history: ForecastPoint[];
  serverNow: number;
}) {
  return (
    <section className="grid items-center gap-10 pt-4 lg:grid-cols-[minmax(0,1.1fr)_minmax(0,0.9fr)] lg:gap-16 lg:pt-10">
      <div className="flex flex-col gap-6">
        <p
          className={cn("num m-0 text-muted-foreground text-xs uppercase tracking-[0.14em]", RISE)}
        >
          Ladder markets on Solana
        </p>
        <h1
          className={cn(
            "m-0 text-balance font-semibold text-[40px] leading-[1.05] tracking-[-0.035em] sm:text-[56px]",
            RISE,
          )}
          style={{ animationDelay: "60ms" }}
        >
          Price any token before it lists.
        </h1>
        <p
          className={cn(
            "m-0 max-w-[540px] text-[17px] text-muted-foreground leading-relaxed",
            RISE,
          )}
          style={{ animationDelay: "120ms" }}
        >
          Above $500K? $750K? $1M? Buy <span className="text-yes">YES</span> or{" "}
          <span className="text-no">NO</span> at each rung. Together they forecast where a token
          lands, and on-chain data settles it.
        </p>
        <div className={cn("flex flex-wrap gap-3", RISE)} style={{ animationDelay: "180ms" }}>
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
        <p
          className={cn("m-0 text-muted-foreground text-sm", RISE)}
          style={{ animationDelay: "240ms" }}
        >
          Solana devnet. Free test USDC, fees covered.
        </p>
      </div>
      {featured ? (
        <FeaturedLadder item={featured} history={history} serverNow={serverNow} />
      ) : list?.settled[0] ? (
        <SettledCard item={list.settled[0]} />
      ) : null}
    </section>
  );
}

function FeaturedLadder({
  item,
  history,
  serverNow,
}: {
  item: LadderListItem;
  history: ForecastPoint[];
  serverNow: number;
}) {
  return (
    <Panel className={cn("overflow-hidden", RISE)} style={{ animationDelay: "200ms" }}>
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
      <div className="px-5 pt-4 pb-3">
        <LiveForecast ladder={item} history={history} tradable height={190} compact />
      </div>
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
          ) : item.outOfOrder ? (
            "A trade put two rungs out of order"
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

/** An open launch ladder: what "before it lists" looks like on a real launch. */
function LaunchSection({ item, serverNow }: { item: LadderListItem; serverNow: number }) {
  const fmt = strikeFormat("launch");
  const launch = item.launch;
  return (
    <section className="grid items-center gap-8 lg:grid-cols-[minmax(0,0.9fr)_minmax(0,1.1fr)] lg:gap-16">
      <SectionHeading
        eyebrow="Before it lists"
        title={`${item.assetSymbol} doesn't trade yet. Its ladder does.`}
      >
        {launch?.saleFdvUsd ? (
          <>
            Its public sale values it at{" "}
            <span className="num text-foreground">{fmt.strike(launch.saleFdvUsd)}</span>.{" "}
          </>
        ) : null}
        Where will its FDV be a day after launch? Each rung is a yes/no market, settled from its
        first pools.
      </SectionHeading>
      <Panel className="overflow-hidden">
        <PanelHeader className="items-center">
          <span className="flex items-center gap-2 font-medium text-sm">
            <span aria-hidden className="relative flex size-2">
              <span className="absolute inline-flex size-full animate-ping rounded-full bg-yes opacity-60 motion-reduce:hidden" />
              <span className="relative inline-flex size-2 rounded-full bg-yes" />
            </span>
            {item.assetSymbol} FDV
            {launch ? (
              <span className="text-muted-foreground">
                · launches {formatUtc(launch.launchTime).split(",")[0]}
              </span>
            ) : null}
          </span>
          <span className="text-muted-foreground text-xs">
            Closes in <Countdown to={item.settleTime} serverNow={serverNow} />
          </span>
        </PanelHeader>
        <div className="flex flex-col gap-3 px-5 py-4">
          <p className="m-0 text-muted-foreground text-xs">
            Chance {ladderSubject(item)} ends above each strike
          </p>
          <MiniLadder rungs={item.rungs} spot={null} asset={item.assetSymbol} kind="launch" />
        </div>
        <Link
          href={`/l/${item.id}`}
          className="group flex items-center justify-between gap-3 border-line border-t px-5 py-3.5 text-sm no-underline hover:bg-raised"
        >
          <span className="text-muted-foreground">
            {item.likely ? (
              <>
                Most likely{" "}
                <span className="num text-foreground">{rangeLabel(item.likely, fmt)}</span>,{" "}
                <span className="num text-foreground">{formatChance(item.likely.probability)}</span>
              </>
            ) : (
              "Live odds load on the ladder"
            )}
          </span>
          <span className="flex items-center gap-1 text-yes">
            Trade the launch
            <ArrowRight
              aria-hidden
              className="size-4 transition-transform duration-150 ease-out group-hover:translate-x-0.5"
            />
          </span>
        </Link>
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
        A winning share pays $1, so 62¢ means about a 62% chance.{" "}
        {live ? "Live prices from today's ladder." : "An example ladder."}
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
      body: "Strikes around today's price, each a yes/no market.",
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
      body: "The last five one-minute pool prices are averaged and checked against Pyth.",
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
      <SectionHeading
        eyebrow="What happens"
        title="From open to paid, with nobody deciding by hand"
      >
        Fixed rules, run by a keeper and enforced on Solana.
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
    a: "One question asked at several prices. Each price is a rung: a yes/no market on whether the token settles above it.",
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
    q: "What does “before it lists” mean?",
    a: "Launch ladders price a new token's value a day after launch, before it trades. The replays show how past launches would have settled.",
  },
  {
    q: "Can I sell before the close?",
    a: "Yes, back to the rung's pool at its current price. After the close, claim winnings from Portfolio.",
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
