import Link from "next/link";
import { formatStrike, formatUsd } from "@/lib/format";

export interface FdvPoint {
  symbol: string;
  fdv: number;
  href: string;
}

const TICKS = [1e8, 1e9, 1e10, 1e11];
const ROWS = 3;
const ROW_HEIGHT = 30;

/**
 * Settled launches on one log-scale axis, so a $300M launch and a $60B one fit side by side.
 * Labels take turns over three rows so close neighbours don't collide.
 */
export function FdvStrip({ points }: { points: FdvPoint[] }) {
  const lo = Math.log10(TICKS[0] as number);
  const hi = Math.log10(TICKS.at(-1) as number);
  const at = (fdv: number) => ((Math.log10(fdv) - lo) / (hi - lo)) * 100;
  const sorted = [...points].sort((a, b) => a.fdv - b.fdv);
  return (
    <figure className="m-0 flex flex-col gap-2">
      <div className="relative mx-6" style={{ height: ROWS * ROW_HEIGHT + 24 }}>
        {sorted.map((point, i) => {
          const row = i % ROWS;
          const left = at(point.fdv);
          return (
            <Link
              key={point.symbol}
              href={point.href}
              title={`${point.symbol}: ${formatUsd(point.fdv, { context: "compact" })}`}
              className="group absolute flex flex-col items-center text-foreground no-underline"
              style={{ left: `${left}%`, top: row * ROW_HEIGHT, transform: "translateX(-50%)" }}
            >
              <span className="whitespace-nowrap text-xs leading-none group-hover:text-yes">
                <span className="font-medium">{point.symbol}</span>
                <span className="num hidden text-muted-foreground sm:inline">
                  {" "}
                  {formatUsd(point.fdv, { context: "compact" })}
                </span>
              </span>
              <span
                aria-hidden
                className="w-px bg-line-strong"
                style={{ height: (ROWS - row) * ROW_HEIGHT - 6 }}
              />
              <span
                aria-hidden
                className="size-2.5 rounded-full border-2 border-panel bg-yes group-hover:scale-125"
              />
            </Link>
          );
        })}
        <span aria-hidden className="absolute right-0 bottom-[7px] left-0 h-px bg-line-strong" />
      </div>
      <figcaption className="relative mx-6 h-4">
        {TICKS.map((tick) => (
          <span
            key={tick}
            className="num -translate-x-1/2 absolute text-[11px] text-muted-foreground"
            style={{ left: `${at(tick)}%` }}
          >
            {formatStrike(tick, "fdv")}
          </span>
        ))}
      </figcaption>
    </figure>
  );
}
