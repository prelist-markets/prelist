import type { ForecastBand } from "@/lib/forecast";
import { cn } from "@/lib/utils";

/**
 * Where the market's forecast sits within a ladder's strikes: the track spans the lowest to the
 * highest strike, the tint is the middle 50%, the tick is the median. Launch ladders span decades
 * of FDV, so they're placed on a log scale.
 */
export function ForecastStrip({
  lowest,
  highest,
  band,
  kind,
  className,
}: {
  lowest: number;
  highest: number;
  band: ForecastBand | null;
  kind: "price" | "launch";
  className?: string;
}) {
  const f = (v: number) => (kind === "launch" ? Math.log(v) : v);
  const at = (v: number) => {
    const share = (f(v) - f(lowest)) / (f(highest) - f(lowest) || 1);
    return `${Math.min(100, Math.max(0, share * 100)).toFixed(2)}%`;
  };
  return (
    <span aria-hidden className={cn("relative block h-3", className)}>
      <span className="absolute inset-x-0 top-1/2 h-1 -translate-y-1/2 rounded-full bg-track" />
      {band ? (
        <>
          <span
            className="absolute top-1/2 h-1.5 -translate-y-1/2 rounded-full bg-yes/40"
            style={{
              left: at(band.low),
              width: `calc(${at(band.high)} - ${at(band.low)})`,
            }}
          />
          <span
            className="absolute top-0 h-3 w-0.5 -translate-x-1/2 rounded-full bg-yes"
            style={{ left: at(band.mid) }}
          />
        </>
      ) : null}
    </span>
  );
}
