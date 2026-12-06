"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import type { ForecastPoint } from "@/lib/forecast";
import { type StrikeFormat, strikeFormat } from "@/lib/ladder";
import { cn } from "@/lib/utils";

const PAD = { top: 14, right: 64, bottom: 24, left: 4 };

function clock(t: number): string {
  return new Date(t).toISOString().slice(11, 16);
}

function day(t: number): string {
  return new Date(t).toLocaleDateString("en-GB", {
    day: "numeric",
    month: "short",
    timeZone: "UTC",
  });
}

/**
 * The market's forecast over time: the median (line) and middle 50% (band) implied by the rung
 * prices, the token's price when known (dotted), and each rung's strike as a gridline, so the
 * ladder itself is the scale. The newest point pulses while the ladder trades.
 */
export function ForecastChart({
  points,
  strikes,
  kind,
  live = false,
  height = 220,
  className,
}: {
  points: ForecastPoint[];
  strikes: number[];
  kind: "price" | "launch";
  /** Pulse the newest point: the ladder is trading and the series is still growing. */
  live?: boolean;
  height?: number;
  className?: string;
}) {
  const fmt: StrikeFormat = strikeFormat(kind);
  const log = kind === "launch";
  const ref = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(640);
  const [hover, setHover] = useState<number | null>(null);

  useEffect(() => {
    const element = ref.current;
    if (!element) return;
    const observer = new ResizeObserver(([entry]) => {
      if (entry) setWidth(Math.max(260, Math.floor(entry.contentRect.width)));
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  const domain = useMemo(() => {
    const values = points.flatMap((p) => [p.low, p.high, ...(p.spot === null ? [] : [p.spot])]);
    if (values.length === 0) return null;
    const f = (v: number) => (log ? Math.log(v) : v);
    const lo = Math.min(...values.map(f));
    const hi = Math.max(...values.map(f));
    // A quiet market still needs height: pad by a share of the level itself.
    const span = Math.max(hi - lo, log ? 0.15 : Math.abs(hi) * 0.01);
    return { min: lo - span * 0.25, max: hi + span * 0.25 };
  }, [points, log]);

  const plotW = width - PAD.left - PAD.right;
  const plotH = height - PAD.top - PAD.bottom;
  const t0 = points[0]?.t ?? 0;
  const t1 = points.at(-1)?.t ?? 1;
  const tSpan = Math.max(t1 - t0, 60_000);
  const x = (t: number) => PAD.left + ((t - t0) / tSpan) * plotW;
  const y = (v: number) => {
    if (!domain) return 0;
    const fv = log ? Math.log(v) : v;
    return PAD.top + (1 - (fv - domain.min) / (domain.max - domain.min)) * plotH;
  };
  const inside = (v: number) => {
    if (!domain) return false;
    const fv = log ? Math.log(v) : v;
    return fv >= domain.min && fv <= domain.max;
  };

  const line = (pick: (p: ForecastPoint) => number | null) => {
    let d = "";
    let pen = false;
    for (const p of points) {
      const v = pick(p);
      if (v === null) {
        pen = false;
        continue;
      }
      d += `${pen ? "L" : "M"}${x(p.t).toFixed(1)},${y(v).toFixed(1)}`;
      pen = true;
    }
    return d;
  };
  const band =
    points.length > 1
      ? `${points.map((p, i) => `${i ? "L" : "M"}${x(p.t).toFixed(1)},${y(p.high).toFixed(1)}`).join("")}${[
          ...points,
        ]
          .reverse()
          .map((p) => `L${x(p.t).toFixed(1)},${y(p.low).toFixed(1)}`)
          .join("")}Z`
      : "";
  const hasSpot = points.some((p) => p.spot !== null);
  const last = points.at(-1);
  const shown = hover !== null ? points[hover] : null;

  const onMove = (event: React.PointerEvent<SVGSVGElement>) => {
    if (points.length === 0) return;
    const box = event.currentTarget.getBoundingClientRect();
    const t = t0 + (((event.clientX - box.left) / box.width) * width - PAD.left) * (tSpan / plotW);
    let best = 0;
    for (let i = 1; i < points.length; i++) {
      if (
        Math.abs((points[i] as ForecastPoint).t - t) <
        Math.abs((points[best] as ForecastPoint).t - t)
      )
        best = i;
    }
    setHover(best);
  };

  const ticks = points.length > 1 ? [0, 0.5, 1].map((f) => t0 + f * tSpan) : [];
  const multiDay = tSpan > 20 * 3_600_000;

  return (
    <div ref={ref} className={cn("relative", className)}>
      <svg
        width={width}
        height={height}
        role="img"
        aria-label={
          last
            ? `Market median ${fmt.strike(last.mid)}, middle 50% ${fmt.range(last.low, last.high)}, over ${points.length} readings`
            : "No forecast yet"
        }
        onPointerMove={onMove}
        onPointerLeave={() => setHover(null)}
        className="block touch-none select-none"
      >
        {strikes.filter(inside).map((k) => (
          <g key={k}>
            <line
              x1={PAD.left}
              x2={PAD.left + plotW}
              y1={y(k)}
              y2={y(k)}
              stroke="var(--line)"
              strokeDasharray="2 4"
            />
            <text
              x={width - PAD.right + 10}
              y={y(k)}
              dy="0.35em"
              className="num fill-muted-foreground text-[11px]"
            >
              {fmt.strike(k)}
            </text>
          </g>
        ))}
        {ticks.map((t, i) => (
          <text
            key={t}
            x={x(t)}
            y={height - 6}
            textAnchor={i === 0 ? "start" : i === ticks.length - 1 ? "end" : "middle"}
            className="num fill-muted-foreground text-[11px]"
          >
            {multiDay ? `${day(t)} ${clock(t)}` : clock(t)}
          </text>
        ))}
        {band ? (
          <path
            d={band}
            fill="var(--yes)"
            fillOpacity={0.12}
            className="motion-safe:animate-[forecast-fade_700ms_ease-out_both]"
          />
        ) : null}
        {hasSpot ? (
          <path
            d={line((p) => p.spot)}
            fill="none"
            stroke="var(--foreground)"
            strokeOpacity={0.55}
            strokeWidth={1.25}
            strokeDasharray="1 3"
            strokeLinecap="round"
          />
        ) : null}
        <path
          d={line((p) => p.mid)}
          fill="none"
          stroke="var(--yes)"
          strokeWidth={2}
          strokeLinejoin="round"
          strokeLinecap="round"
          pathLength={1}
          className="motion-safe:animate-[forecast-draw_900ms_ease-out_both] [stroke-dasharray:1]"
        />
        {shown ? (
          <g>
            <line
              x1={x(shown.t)}
              x2={x(shown.t)}
              y1={PAD.top}
              y2={PAD.top + plotH}
              stroke="var(--line-strong)"
            />
            <circle cx={x(shown.t)} cy={y(shown.mid)} r={3.5} fill="var(--yes)" />
          </g>
        ) : null}
      </svg>
      {last && !shown ? (
        <span
          aria-hidden
          className="pointer-events-none absolute flex size-2.5 -translate-x-1/2 -translate-y-1/2"
          style={{ left: x(last.t), top: y(last.mid) }}
        >
          {live ? (
            <span className="absolute inline-flex size-full animate-ping rounded-full bg-yes opacity-60 motion-reduce:hidden" />
          ) : null}
          <span className="relative inline-flex size-2.5 rounded-full bg-yes ring-2 ring-panel" />
        </span>
      ) : null}
      {shown ? (
        <div className="pointer-events-none absolute top-1 left-2 flex flex-col gap-0.5 rounded-md border border-line bg-panel/95 px-2.5 py-1.5 text-xs shadow-sm backdrop-blur">
          <span className="num text-muted-foreground">
            {day(shown.t)} {clock(shown.t)} UTC
          </span>
          <span>
            Median <span className="num text-yes">{fmt.strike(shown.mid)}</span>
          </span>
          <span className="text-muted-foreground">
            50% in <span className="num text-foreground">{fmt.range(shown.low, shown.high)}</span>
          </span>
          {shown.spot !== null ? (
            <span className="text-muted-foreground">
              Price <span className="num text-foreground">{fmt.strike(shown.spot)}</span>
            </span>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
