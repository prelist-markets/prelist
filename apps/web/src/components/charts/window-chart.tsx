"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { formatSettlementValue } from "@/lib/format";
import { cn } from "@/lib/utils";

export interface WindowSeries {
  name: string;
  /** One value per minute slot; null when the source had no price that minute. */
  values: (number | null)[];
  tone: "primary" | "neutral" | "muted";
  /** The series the settlement value was computed from. */
  used?: boolean;
}

const HEIGHT = 220;
const PAD = { top: 16, right: 72, bottom: 28, left: 8 };

const STROKE: Record<WindowSeries["tone"], string> = {
  primary: "var(--yes)",
  neutral: "var(--foreground)",
  muted: "var(--muted-foreground)",
};
const DASH: Record<WindowSeries["tone"], string | undefined> = {
  primary: undefined,
  neutral: "1 4",
  muted: "6 4",
};

/**
 * The minutes of a settlement window, one line per price source, with the settlement value as a
 * reference line. Lines break where a source didn't trade. The table beside it carries the exact
 * numbers; this shows how close the sources ran.
 */
export function WindowChart({
  labels,
  series,
  average,
  averageLabel,
}: {
  /** One label per minute slot, e.g. "15:55". */
  labels: string[];
  series: WindowSeries[];
  average: number | null;
  averageLabel: string;
}) {
  const format = (value: number) => formatSettlementValue(value);
  const ref = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(720);
  const [hover, setHover] = useState<number | null>(null);

  useEffect(() => {
    const element = ref.current;
    if (!element) return;
    const observer = new ResizeObserver(([entry]) => {
      if (entry) setWidth(Math.max(280, Math.floor(entry.contentRect.width)));
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  const { min, max } = useMemo(() => {
    const all = series.flatMap((s) => s.values.filter((v): v is number => v !== null));
    if (average !== null) all.push(average);
    const lo = Math.min(...all);
    const hi = Math.max(...all);
    // A flat window still needs some height, so pad by a share of the price itself.
    const span = Math.max(hi - lo, Math.abs(hi) * 0.0005);
    return { min: lo - span * 0.2, max: hi + span * 0.2 };
  }, [series, average]);

  const slots = labels.length;
  const plotWidth = width - PAD.left - PAD.right;
  const plotHeight = HEIGHT - PAD.top - PAD.bottom;
  const x = (i: number) => PAD.left + ((i + 0.5) / slots) * plotWidth;
  const y = (v: number) => PAD.top + (1 - (v - min) / (max - min)) * plotHeight;
  const ticks = [0, 1, 2, 3].map((i) => min + ((max - min) * (i + 0.5)) / 4);
  // Label every minute when they fit, else every few.
  const labelEvery = Math.max(1, Math.ceil(slots / Math.floor(plotWidth / 56)));

  const paths = series.map((s) => {
    let d = "";
    let pen = false;
    s.values.forEach((v, i) => {
      if (v === null) {
        pen = false;
        return;
      }
      d += `${pen ? "L" : "M"}${x(i).toFixed(1)},${y(v).toFixed(1)}`;
      pen = true;
    });
    return d;
  });

  const onMove = (event: React.PointerEvent<SVGSVGElement>) => {
    const box = event.currentTarget.getBoundingClientRect();
    const px = ((event.clientX - box.left) / box.width) * width - PAD.left;
    const i = Math.floor((px / plotWidth) * slots);
    setHover(i >= 0 && i < slots ? i : null);
  };

  return (
    <div className="flex flex-col gap-3">
      <ul className="m-0 flex list-none flex-wrap gap-x-5 gap-y-1 p-0 text-muted-foreground text-xs">
        {series.map((s) => (
          <li key={s.name} className="flex items-center gap-2">
            <svg width="22" height="8" aria-hidden className="overflow-visible">
              <line
                x1="0"
                x2="22"
                y1="4"
                y2="4"
                stroke={STROKE[s.tone]}
                strokeWidth={2}
                strokeDasharray={DASH[s.tone]}
                strokeLinecap="round"
              />
            </svg>
            <span className={cn(s.used && "text-foreground")}>
              {s.name}
              {s.used ? " (used)" : ""}
            </span>
          </li>
        ))}
        {average !== null ? (
          <li className="flex items-center gap-2">
            <span
              aria-hidden
              className="h-0 w-[22px] border-foreground/60 border-t border-dashed"
            />
            <span>{averageLabel}</span>
          </li>
        ) : null}
      </ul>
      <div ref={ref} className="relative">
        <svg
          width={width}
          height={HEIGHT}
          role="img"
          aria-label={`${series.map((s) => s.name).join(", ")} by minute; the table below has every value`}
          onPointerMove={onMove}
          onPointerLeave={() => setHover(null)}
          className="block touch-none select-none"
        >
          {ticks.map((t) => (
            <g key={t}>
              <line
                x1={PAD.left}
                x2={PAD.left + plotWidth}
                y1={y(t)}
                y2={y(t)}
                stroke="var(--line)"
                strokeWidth={1}
              />
              <text
                x={width - PAD.right + 10}
                y={y(t)}
                dy="0.35em"
                className="num fill-muted-foreground text-[11px]"
              >
                {format(t)}
              </text>
            </g>
          ))}
          {labels.map((label, i) =>
            i % labelEvery === 0 ? (
              <text
                key={label}
                x={x(i)}
                y={HEIGHT - 8}
                textAnchor="middle"
                className="num fill-muted-foreground text-[11px]"
              >
                {label}
              </text>
            ) : null,
          )}
          {average !== null ? (
            <line
              x1={PAD.left}
              x2={PAD.left + plotWidth}
              y1={y(average)}
              y2={y(average)}
              stroke="var(--foreground)"
              strokeOpacity={0.6}
              strokeDasharray="4 4"
              strokeWidth={1}
            />
          ) : null}
          {hover !== null ? (
            <line
              x1={x(hover)}
              x2={x(hover)}
              y1={PAD.top}
              y2={PAD.top + plotHeight}
              stroke="var(--line-strong)"
              strokeWidth={1}
            />
          ) : null}
          {series.map((s, si) => (
            <g key={s.name}>
              <path
                d={paths[si]}
                fill="none"
                stroke={STROKE[s.tone]}
                strokeWidth={2}
                strokeDasharray={DASH[s.tone]}
                strokeLinecap="round"
                strokeLinejoin="round"
                opacity={s.tone === "primary" ? 1 : 0.75}
              />
              {s.tone === "primary"
                ? s.values.map((v, i) =>
                    v === null ? null : (
                      <circle
                        // biome-ignore lint/suspicious/noArrayIndexKey: one dot per fixed minute slot
                        key={i}
                        cx={x(i)}
                        cy={y(v)}
                        r={hover === i ? 5 : 3.5}
                        fill={STROKE[s.tone]}
                        stroke="var(--panel)"
                        strokeWidth={2}
                      />
                    ),
                  )
                : null}
            </g>
          ))}
        </svg>
        {hover !== null ? (
          <div
            className="pointer-events-none absolute top-2 z-10 flex min-w-40 flex-col gap-1 rounded-lg border border-line-strong bg-panel px-3 py-2 text-xs shadow-[0_8px_24px_rgb(0_0_0/0.12)]"
            style={
              x(hover) > width / 2 ? { right: width - x(hover) + 12 } : { left: x(hover) + 12 }
            }
          >
            <span className="num text-muted-foreground">{labels[hover]}</span>
            {series.map((s) => (
              <span key={s.name} className="flex justify-between gap-4">
                <span className="text-muted-foreground">{s.name}</span>
                <span className="num">
                  {s.values[hover] === null ? "no trade" : format(s.values[hover] as number)}
                </span>
              </span>
            ))}
          </div>
        ) : null}
      </div>
    </div>
  );
}
