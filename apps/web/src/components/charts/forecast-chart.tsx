"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import type { ForecastPoint } from "@/lib/forecast";
import { strikeFormat } from "@/lib/ladder";
import { cn } from "@/lib/utils";

const PAD = { top: 16, right: 84, bottom: 26, left: 4 };
const HOUR = 3_600_000;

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

/** Round hours (or days) that fit the width, so ticks read 12:00, 14:00, 16:00. */
function timeTicks(t0: number, t1: number, room: number): number[] {
  const span = t1 - t0;
  const steps = [0.25, 0.5, 1, 2, 3, 6, 12, 24, 48].map((h) => h * HOUR);
  const step = steps.find((s) => span / s <= Math.max(2, room)) ?? 48 * HOUR;
  const ticks: number[] = [];
  for (let t = Math.ceil(t0 / step) * step; t <= t1; t += step) ticks.push(t);
  return ticks;
}

/**
 * The market's forecast over time: the median (line) and middle 50% (band) implied by the rung
 * prices, the token's price when known (dotted), and each rung's strike as a gridline, so the
 * ladder itself is the scale. The latest median and price are tagged at the right edge.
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
  const fmt = strikeFormat(kind);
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

  const f = (v: number) => (log ? Math.log(v) : v);
  const domain = useMemo(() => {
    const values = points.flatMap((p) => [p.low, p.high, ...(p.spot === null ? [] : [p.spot])]);
    if (values.length === 0) return null;
    const scaled = values.map((v) => (log ? Math.log(v) : v));
    const lo = Math.min(...scaled);
    const hi = Math.max(...scaled);
    // A quiet market still needs height: pad by a share of the level itself.
    const span = Math.max(hi - lo, log ? 0.15 : Math.abs(hi) * 0.01);
    return { min: lo - span * 0.2, max: hi + span * 0.2 };
  }, [points, log]);

  const plotW = width - PAD.left - PAD.right;
  const plotH = height - PAD.top - PAD.bottom;
  const t0 = points[0]?.t ?? 0;
  const t1 = points.at(-1)?.t ?? 1;
  const tSpan = Math.max(t1 - t0, 60_000);
  const x = (t: number) => PAD.left + ((t - t0) / tSpan) * plotW;
  const y = (v: number) =>
    domain ? PAD.top + (1 - (f(v) - domain.min) / (domain.max - domain.min)) * plotH : 0;
  const inside = (v: number) => domain !== null && f(v) >= domain.min && f(v) <= domain.max;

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

  const last = points.at(-1);
  const lastSpot = [...points].reverse().find((p) => p.spot !== null)?.spot ?? null;
  // End tags, kept apart so they never overlap; strike labels near a tag step aside.
  const tags: { key: string; value: number; y: number; tone: "yes" | "fg" }[] = [];
  if (last) tags.push({ key: "mid", value: last.mid, y: y(last.mid), tone: "yes" });
  if (lastSpot !== null) {
    const raw = y(lastSpot);
    const mid = tags[0]?.y;
    const yTag = mid !== undefined && Math.abs(raw - mid) < 20 ? mid + (raw < mid ? -20 : 20) : raw;
    tags.push({ key: "spot", value: lastSpot, y: yTag, tone: "fg" });
  }
  const shownStrikes = strikes.filter(
    (k) => inside(k) && tags.every((tag) => Math.abs(y(k) - tag.y) > 14),
  );

  const shown = hover !== null ? (points[hover] ?? null) : null;
  const onMove = (event: React.PointerEvent<SVGSVGElement>) => {
    if (points.length === 0) return;
    const box = event.currentTarget.getBoundingClientRect();
    const t = t0 + (((event.clientX - box.left) / box.width) * width - PAD.left) * (tSpan / plotW);
    let best = 0;
    for (let i = 1; i < points.length; i++) {
      const p = points[i] as ForecastPoint;
      if (Math.abs(p.t - t) < Math.abs((points[best] as ForecastPoint).t - t)) best = i;
    }
    setHover(best);
  };

  // Labels centred on a tick; ones that would run off either edge are dropped.
  const ticks = (points.length > 1 ? timeTicks(t0, t1, Math.floor(plotW / 90)) : []).filter(
    (t) => x(t) > PAD.left + 20 && x(t) < PAD.left + plotW - 20,
  );
  const multiDay = tSpan > 20 * HOUR;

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
        <defs>
          <linearGradient id="forecast-band" x1="0" x2="0" y1="0" y2="1">
            <stop offset="0%" stopColor="var(--yes)" stopOpacity={0.2} />
            <stop offset="50%" stopColor="var(--yes)" stopOpacity={0.1} />
            <stop offset="100%" stopColor="var(--yes)" stopOpacity={0.2} />
          </linearGradient>
        </defs>
        {shownStrikes.map((k) => (
          <g key={k}>
            <line
              x1={PAD.left}
              x2={PAD.left + plotW}
              y1={y(k)}
              y2={y(k)}
              stroke="var(--line-strong)"
              strokeOpacity={0.7}
              strokeDasharray="2 5"
            />
            <text
              x={width - PAD.right + 12}
              y={y(k)}
              dy="0.35em"
              className="num fill-muted-foreground text-[11px]"
            >
              {fmt.strike(k)}
            </text>
          </g>
        ))}
        {ticks.map((t) => (
          <text
            key={t}
            x={x(t)}
            y={height - 6}
            textAnchor="middle"
            className="num fill-muted-foreground text-[11px]"
          >
            {multiDay && new Date(t).getUTCHours() === 0 ? day(t) : clock(t)}
          </text>
        ))}
        {band ? (
          <path
            d={band}
            fill="url(#forecast-band)"
            className="motion-safe:animate-[forecast-fade_700ms_ease-out_both]"
          />
        ) : null}
        {lastSpot !== null ? (
          <path
            d={line((p) => p.spot)}
            fill="none"
            stroke="var(--foreground)"
            strokeOpacity={0.6}
            strokeWidth={1.25}
            strokeDasharray="1 3"
            strokeLinecap="round"
          />
        ) : null}
        <path
          d={line((p) => p.mid)}
          fill="none"
          stroke="var(--yes)"
          strokeWidth={2.25}
          strokeLinejoin="round"
          strokeLinecap="round"
          pathLength={1}
          className="motion-safe:animate-[forecast-draw_1100ms_cubic-bezier(0.22,1,0.36,1)_both] [stroke-dasharray:1]"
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
            {shown.spot !== null ? (
              <circle cx={x(shown.t)} cy={y(shown.spot)} r={3} fill="var(--foreground)" />
            ) : null}
            <circle cx={x(shown.t)} cy={y(shown.mid)} r={4} fill="var(--yes)" />
          </g>
        ) : null}
        {tags.map((tag) => (
          <g key={tag.key}>
            <rect
              x={width - PAD.right + 6}
              y={tag.y - 10}
              width={PAD.right - 8}
              height={20}
              rx={5}
              fill={tag.tone === "yes" ? "var(--yes)" : "var(--raised)"}
              stroke={tag.tone === "yes" ? "none" : "var(--line-strong)"}
            />
            <text
              x={width - PAD.right + 12}
              y={tag.y}
              dy="0.35em"
              className={cn(
                "num text-[11px]",
                tag.tone === "yes" ? "fill-yes-ink font-semibold" : "fill-foreground",
              )}
            >
              {fmt.strike(tag.value)}
            </text>
          </g>
        ))}
      </svg>
      {last && !shown ? (
        <span
          aria-hidden
          className="-translate-x-1/2 -translate-y-1/2 pointer-events-none absolute flex size-2.5"
          style={{ left: x(last.t), top: y(last.mid) }}
        >
          {live ? (
            <span className="absolute inline-flex size-full animate-ping rounded-full bg-yes opacity-60 motion-reduce:hidden" />
          ) : null}
          <span className="relative inline-flex size-2.5 rounded-full bg-yes ring-2 ring-panel" />
        </span>
      ) : null}
      {shown ? (
        <div
          className="pointer-events-none absolute top-2 flex w-44 flex-col gap-0.5 rounded-lg border border-line bg-panel px-3 py-2 text-xs shadow-[0_6px_20px_-6px_rgb(0_0_0/0.45)]"
          style={{
            left: Math.min(Math.max(x(shown.t) + 12, 4), width - PAD.right - 180),
          }}
        >
          <span className="num text-muted-foreground">
            {day(shown.t)}, {clock(shown.t)} UTC
          </span>
          <span className="flex justify-between">
            Median <span className="num text-yes">{fmt.strike(shown.mid)}</span>
          </span>
          <span className="flex justify-between text-muted-foreground">
            Middle 50%{" "}
            <span className="num text-foreground">{fmt.range(shown.low, shown.high)}</span>
          </span>
          {shown.spot !== null ? (
            <span className="flex justify-between text-muted-foreground">
              Price <span className="num text-foreground">{fmt.strike(shown.spot)}</span>
            </span>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
