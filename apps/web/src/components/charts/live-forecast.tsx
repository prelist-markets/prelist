"use client";

import { useQuery } from "@tanstack/react-query";
import { ArrowDownRight, ArrowUpRight } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { type ForecastPoint, forecastBand } from "@/lib/forecast";
import type { LiveResponse } from "@/lib/ladder";
import { strikeFormat } from "@/lib/ladder";
import { cn } from "@/lib/utils";
import { ForecastChart } from "./forecast-chart";

const LIVE_REFRESH_MS = 5_000;
/** About an hour of 5-second readings on top of the 5-minute history. */
const MAX_LIVE_POINTS = 720;

export interface ForecastLadder {
  id: string;
  kind: "price" | "launch";
  /** Rung index and strike, in any order. */
  rungs: { index: number; strike: number }[];
}

/** The live tail: one point per live reading, appended to the stored history. */
function useForecastSeries(ladder: ForecastLadder, history: ForecastPoint[], tradable: boolean) {
  const { data } = useQuery({
    queryKey: ["live", ladder.id],
    queryFn: async (): Promise<LiveResponse> => {
      const response = await fetch(`/api/ladders/${ladder.id}/live`, { cache: "no-store" });
      if (!response.ok) throw new Error("live state unavailable");
      return response.json();
    },
    refetchInterval: tradable ? LIVE_REFRESH_MS : false,
    enabled: tradable,
  });
  const [tail, setTail] = useState<ForecastPoint[]>([]);
  const sorted = useMemo(() => [...ladder.rungs].sort((a, b) => a.strike - b.strike), [ladder]);

  useEffect(() => {
    const live = data?.live;
    if (!live) return;
    const prices = sorted.map((r) => live.rungs.find((x) => x.index === r.index)?.yesPrice ?? null);
    if (prices.some((p) => p === null)) return;
    const band = forecastBand(
      sorted.map((r) => r.strike),
      prices as number[],
      ladder.kind === "launch" ? "log" : "linear",
    );
    if (!band) return;
    const point: ForecastPoint = { t: live.at, spot: live.spot?.priceUsd ?? null, ...band };
    setTail((current) =>
      current.at(-1)?.t === point.t ? current : [...current, point].slice(-MAX_LIVE_POINTS),
    );
  }, [data, sorted, ladder.kind]);

  const lastStored = history.at(-1)?.t ?? 0;
  return [...history, ...tail.filter((p) => p.t > lastStored)];
}

type Range = "1h" | "6h" | "all";
const RANGE_MS: Record<Range, number> = {
  "1h": 3_600_000,
  "6h": 21_600_000,
  all: Number.POSITIVE_INFINITY,
};

/**
 * The forecast chart with its headline: the market's median now, how far it has moved over the
 * shown range, and the middle 50%.
 */
export function LiveForecast({
  ladder,
  history,
  tradable,
  height,
  compact = false,
  className,
}: {
  ladder: ForecastLadder;
  history: ForecastPoint[];
  tradable: boolean;
  height?: number;
  /** A tighter headline for cards. */
  compact?: boolean;
  className?: string;
}) {
  const all = useForecastSeries(ladder, history, tradable);
  const [range, setRange] = useState<Range>("all");
  const end = all.at(-1)?.t ?? 0;
  const span = end - (all[0]?.t ?? end);
  const points = range === "all" ? all : all.filter((p) => p.t >= end - RANGE_MS[range]);
  const fmt = strikeFormat(ladder.kind);
  const first = points[0];
  const last = points.at(-1);
  const change = first && last && points.length > 1 ? last.mid / first.mid - 1 : null;
  const strikes = ladder.rungs.map((r) => r.strike);
  // Offer shorter views only when there's more history than they show.
  const ranges = (["1h", "6h", "all"] as const).filter((r) => r === "all" || span > RANGE_MS[r]);

  return (
    <div className={cn("flex flex-col gap-3", className)}>
      <div className="flex flex-wrap items-start justify-between gap-x-6 gap-y-2">
        <div className="flex flex-col gap-1">
          <span className="text-muted-foreground text-xs">
            {ladder.kind === "launch" ? "Market's FDV forecast" : "Market's forecast"}
          </span>
          <span className="flex items-baseline gap-2.5">
            <span
              className={cn(
                "num font-medium tracking-[-0.02em]",
                compact ? "text-[24px]" : "text-[32px] leading-none",
              )}
            >
              {last ? fmt.strike(last.mid) : "—"}
            </span>
            {change !== null && Math.abs(change) >= 0.0005 ? (
              <span
                className={cn(
                  "num flex items-center gap-0.5 text-xs",
                  change > 0 ? "text-yes" : "text-no",
                )}
              >
                {change > 0 ? (
                  <ArrowUpRight aria-hidden className="size-3.5" />
                ) : (
                  <ArrowDownRight aria-hidden className="size-3.5" />
                )}
                {Math.abs(change * 100).toFixed(1)}%
                <span className="sr-only">{change > 0 ? "up" : "down"} over this range</span>
              </span>
            ) : null}
          </span>
          {last ? (
            <span className="text-muted-foreground text-xs">
              50% chance between{" "}
              <span className="num text-foreground">{fmt.range(last.low, last.high)}</span>
            </span>
          ) : null}
        </div>
        {ranges.length > 1 ? (
          <fieldset className="m-0 flex min-w-0 gap-0.5 rounded-md border border-line p-0.5">
            <legend className="sr-only">Chart range</legend>
            {ranges.map((r) => (
              <button
                key={r}
                type="button"
                aria-pressed={range === r}
                onClick={() => setRange(r)}
                className={cn(
                  "num h-7 rounded px-2.5 text-[11px] uppercase transition-colors duration-150 ease-out",
                  range === r
                    ? "bg-raised text-foreground"
                    : "text-muted-foreground hover:text-foreground",
                )}
              >
                {r}
              </button>
            ))}
          </fieldset>
        ) : null}
      </div>
      {points.length > 0 ? (
        <ForecastChart
          points={points}
          strikes={strikes}
          kind={ladder.kind}
          live={tradable}
          {...(height ? { height } : {})}
        />
      ) : (
        <p className="m-0 py-10 text-center text-muted-foreground text-sm">
          The forecast appears once the rung prices line up.
        </p>
      )}
      <div className="flex flex-wrap gap-x-4 gap-y-1 text-[11px] text-muted-foreground">
        <span className="flex items-center gap-1.5">
          <span aria-hidden className="h-0.5 w-4 rounded bg-yes" /> Median
        </span>
        <span className="flex items-center gap-1.5">
          <span aria-hidden className="h-2.5 w-4 rounded-sm bg-yes/15" /> Middle 50%
        </span>
        {points.some((p) => p.spot !== null) ? (
          <span className="flex items-center gap-1.5">
            <span aria-hidden className="w-4 border-foreground/60 border-t border-dotted" /> Price
          </span>
        ) : null}
        <span className="flex items-center gap-1.5">
          <span aria-hidden className="w-4 border-line-strong border-t border-dashed" /> Strikes
        </span>
      </div>
    </div>
  );
}
