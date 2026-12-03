import type { Metadata } from "next";
import { SourceNote } from "@/components/layout/data-attribution";
import { PageShell } from "@/components/layout/page-shell";
import { Button } from "@/components/ui/button";
import { Notice, Skeleton } from "@/components/ui/notice";
import { Num } from "@/components/ui/num";
import { OddsButton, OutcomeTag, ProbabilityBar } from "@/components/ui/outcome";
import { Panel, PanelHeader } from "@/components/ui/panel";
import { Row, Stat, StatList } from "@/components/ui/stat";
import { formatChance, formatOdds, formatStrike, formatTokenPrice, formatUsd } from "@/lib/format";
import { ControlsDemo } from "./controls-demo";

export const metadata: Metadata = {
  title: "Design system",
  robots: { index: false },
};

// Sample rungs from the approved direction: strikes per docs/market-rules.md 5.1.
const RUNGS = [
  { strike: 72.5, p: 0.06 },
  { strike: 70.5, p: 0.19 },
  { strike: 69, p: 0.36 },
  { strike: 67.5, p: 0.58 },
  { strike: 66, p: 0.8 },
  { strike: 65, p: 0.9 },
];

const SWATCHES = [
  ["background", "bg-background"],
  ["panel", "bg-panel"],
  ["raised", "bg-raised"],
  ["line", "bg-line"],
  ["foreground", "bg-foreground"],
  ["muted", "bg-muted-foreground"],
  ["yes", "bg-yes"],
  ["no", "bg-no"],
  ["sel", "bg-sel"],
  ["sel-line", "bg-sel-line"],
  ["danger", "bg-danger"],
  ["track", "bg-track"],
] as const;

export default function DesignPage() {
  return (
    <PageShell wallet={<Button>Connect wallet</Button>}>
      <section className="flex flex-col gap-2">
        <h1 className="m-0 font-semibold text-[34px] leading-tight tracking-[-0.025em]">
          Signal design system
        </h1>
        <p className="m-0 max-w-[65ch] text-base text-muted-foreground">
          Tokens and base components. Switch the theme in the header to check both.
        </p>
      </section>

      <Panel className="p-5">
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-6">
          {SWATCHES.map(([name, className]) => (
            <div key={name} className="flex flex-col gap-1.5">
              <span className={`h-10 rounded-md border border-line ${className}`} />
              <span className="num text-muted-foreground text-xs">{name}</span>
            </div>
          ))}
        </div>
      </Panel>

      <section className="flex flex-col gap-4">
        <StatList>
          <Stat label="SOL now">
            <Num value={68.12}>{formatTokenPrice(68.12)}</Num>
          </Stat>
          <Stat label="BONK now">
            <Num value={0.00001182}>{formatTokenPrice(0.00001182)}</Num>
          </Stat>
          <Stat label="Volume">
            <Num value={1214}>{formatUsd(1214)}</Num>
          </Stat>
          <Stat label="Profit / loss">
            <Num value={-0.4}>{formatUsd(-0.4, { signed: true })}</Num>
          </Stat>
        </StatList>
        <SourceNote>Spot from the reference pool, updated 12 s ago.</SourceNote>
      </section>

      <div className="flex flex-wrap items-start gap-6">
        <Panel aria-label="Rungs" className="min-w-0 flex-[999_1_560px] overflow-hidden">
          <PanelHeader className="text-muted-foreground text-xs">
            <span>Strike · chance SOL settles above</span>
            <span>Buy yes / no</span>
          </PanelHeader>
          {RUNGS.map(({ strike, p }) => {
            const selected = strike === 69;
            return (
              <div
                key={strike}
                className={`grid grid-cols-[88px_minmax(0,1fr)_56px_auto_auto] items-center gap-3.5 border-line border-b px-5 py-2.5 last:border-b-0 ${selected ? "bg-sel" : ""}`}
              >
                <Num value={strike} className="font-medium text-base">
                  {formatStrike(strike)}
                </Num>
                <ProbabilityBar value={p} emphasis={selected} />
                <Num className="text-right text-base">{formatChance(p)}</Num>
                <OddsButton
                  side="yes"
                  pressed={selected}
                  aria-label={`Buy yes on ${formatStrike(strike)} at ${formatOdds(p)}`}
                >
                  {formatOdds(p)}
                </OddsButton>
                <OddsButton
                  side="no"
                  aria-label={`Buy no on ${formatStrike(strike)} at ${formatOdds(1 - p)}`}
                >
                  {formatOdds(1 - p)}
                </OddsButton>
              </div>
            );
          })}
        </Panel>

        <Panel aria-label="Receipt" className="flex min-w-0 flex-[1_1_320px] flex-col gap-4 p-5">
          <div className="flex items-center gap-2">
            <OutcomeTag side="yes" />
            <OutcomeTag side="no" />
          </div>
          <dl className="m-0 flex flex-col gap-2.5 text-sm">
            <Row label="Average price">{formatOdds(0.366, "detailed")}</Row>
            <Row label="Fee, 2%">{formatUsd(0.5)}</Row>
            <Row label="Minimum, 1% slippage">66.27 YES</Row>
          </dl>
          <Notice title="Trade cancelled, nothing spent">
            YES moved from <span className="num">36.6¢</span> to <span className="num">38.1¢</span>{" "}
            before it filled. That is past your 1% limit.
          </Notice>
          <div className="flex flex-col gap-2">
            <Skeleton className="h-4 w-2/3" />
            <Skeleton className="h-4 w-1/2" />
          </div>
        </Panel>
      </div>

      <Panel className="p-5">
        <ControlsDemo />
      </Panel>
    </PageShell>
  );
}
