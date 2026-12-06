"use client";

import { Num } from "@/components/ui/num";
import { OddsButton, OutcomeTag, ProbabilityBar } from "@/components/ui/outcome";
import { Panel } from "@/components/ui/panel";
import { formatChance, formatOdds } from "@/lib/format";
import type { LiveRung, RungView, TradeSide } from "@/lib/ladder";
import { cn } from "@/lib/utils";
import { useStrikeFormat } from "./strike-format";

export interface Selection {
  rungIndex: number;
  side: TradeSide;
}

// Phones drop the probability bar: the odds column already carries the number.
const GRID =
  "grid grid-cols-[minmax(0,1fr)_44px_auto_auto] items-center gap-2 sm:grid-cols-[minmax(72px,92px)_minmax(0,1fr)_48px_auto_auto] sm:gap-3";

/** A dashed marker between rungs: the current spot, or the settlement value once decided. */
function Marker({ label, value, strong }: { label: string; value: number; strong?: boolean }) {
  const fmt = useStrikeFormat();
  const text = strong ? fmt.value(value) : fmt.strike(value);
  return (
    <div
      className={cn(
        "flex items-center gap-3 border-line border-b px-4 py-1.5 text-xs sm:px-5",
        strong ? "text-foreground" : "text-muted-foreground",
      )}
    >
      <span aria-hidden className="h-0 flex-1 border-line-strong border-t border-dashed" />
      <span>
        {label}{" "}
        <Num value={value} className="text-foreground">
          {text}
        </Num>
      </span>
      <span aria-hidden className="h-0 flex-1 border-line-strong border-t border-dashed" />
    </div>
  );
}

export function RungTable({
  asset,
  rungs,
  live,
  selection,
  onSelect,
  tradable,
  spot,
  settlementValue,
}: {
  asset: string;
  /** Ascending by strike. */
  rungs: RungView[];
  live: LiveRung[];
  selection: Selection | null;
  onSelect: (selection: Selection) => void;
  tradable: boolean;
  spot: number | null;
  settlementValue: number | null;
}) {
  const fmt = useStrikeFormat();
  const byIndex = new Map(live.map((rung) => [rung.index, rung]));
  // Highest strike first: reading down the ladder, YES gets more likely.
  const rows = [...rungs].reverse();
  const marker = settlementValue ?? spot;

  return (
    <Panel aria-label="Rungs" className="min-w-0 flex-[999_1_600px] overflow-hidden">
      <div
        className={cn(GRID, "border-line border-b px-4 py-3 text-muted-foreground text-xs sm:px-5")}
      >
        <span>Strike</span>
        <span className="hidden sm:block">Chance {asset} settles above</span>
        <span className="text-right">{tradable ? "Odds" : ""}</span>
        <span className="w-16 text-center sm:w-20">{tradable ? "Buy yes" : ""}</span>
        <span className="w-16 text-center sm:w-20">{tradable ? "Buy no" : "Result"}</span>
      </div>
      {rows.map((rung, i) => {
        const state = byIndex.get(rung.index);
        const price = state?.yesPrice ?? null;
        const winner = state?.winner ?? rung.outcome;
        const selected = selection?.rungIndex === rung.index;
        const below = rows[i + 1];
        const showMarker =
          marker !== null && marker <= rung.strike && (!below || marker > below.strike);
        const strike = fmt.strike(rung.strike);
        return (
          <div key={rung.index}>
            {i === 0 && marker !== null && marker > rung.strike ? (
              <Marker
                label={settlementValue !== null ? "Settled at" : `${asset} now`}
                value={marker}
                strong={settlementValue !== null}
              />
            ) : null}
            <div
              className={cn(
                GRID,
                "border-line border-b px-4 py-2.5 transition-[background-color] duration-150 ease-out sm:px-5",
                selected && tradable && "bg-sel",
              )}
            >
              <Num value={rung.strike} className="font-medium text-base">
                {strike}
              </Num>
              <ProbabilityBar
                className="hidden sm:block"
                value={price ?? (winner === "YES" ? 1 : 0)}
                emphasis={selected && tradable}
              />
              <Num className="text-right text-base">
                {price !== null ? formatChance(price) : winner ? "" : "--"}
              </Num>
              {tradable && price !== null ? (
                <>
                  <OddsButton
                    side="yes"
                    pressed={selected && selection?.side === "yes"}
                    aria-label={`Buy yes on ${strike} at ${formatOdds(price)}`}
                    onClick={() => onSelect({ rungIndex: rung.index, side: "yes" })}
                  >
                    {formatOdds(price)}
                  </OddsButton>
                  <OddsButton
                    side="no"
                    pressed={selected && selection?.side === "no"}
                    aria-label={`Buy no on ${strike} at ${formatOdds(1 - price)}`}
                    onClick={() => onSelect({ rungIndex: rung.index, side: "no" })}
                  >
                    {formatOdds(1 - price)}
                  </OddsButton>
                </>
              ) : (
                <>
                  <span className="w-16 sm:w-20" />
                  <span className="flex w-16 justify-center sm:w-20">
                    {winner ? (
                      <OutcomeTag side={winner === "YES" ? "yes" : "no"} />
                    ) : (
                      <span className="text-muted-foreground text-xs">Pending</span>
                    )}
                  </span>
                </>
              )}
            </div>
            {showMarker ? (
              <Marker
                label={settlementValue !== null ? "Settled at" : `${asset} now`}
                value={marker}
                strong={settlementValue !== null}
              />
            ) : null}
          </div>
        );
      })}
      <p className="m-0 px-4 py-3 text-muted-foreground text-xs sm:px-5">
        Yes pays 1 USDC if the settlement value is above the strike. Exactly at the strike settles
        No.
      </p>
    </Panel>
  );
}
