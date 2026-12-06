import { formatChance } from "@/lib/format";
import type { CalibrationBin } from "@/lib/replay";

/**
 * Forecast against outcome: each dot is a group of rungs, placed at their average starting odds
 * (across) and the share that resolved YES (up). Dots on the diagonal mean the odds were right.
 */
export function CalibrationChart({ bins }: { bins: CalibrationBin[] }) {
  const filled = bins.filter((bin) => bin.forecast !== null && bin.observed !== null);
  const path = filled
    .map(
      (bin, i) =>
        `${i ? "L" : "M"}${(bin.forecast as number) * 100},${100 - (bin.observed as number) * 100}`,
    )
    .join("");
  return (
    <figure className="m-0 flex flex-col gap-2">
      <div className="grid grid-cols-[28px_minmax(0,1fr)] gap-2">
        <div className="num flex flex-col justify-between py-0.5 text-right text-[11px] text-muted-foreground">
          <span>100%</span>
          <span>50%</span>
          <span>0%</span>
        </div>
        <div className="relative aspect-square w-full max-w-[320px]">
          <svg
            viewBox="0 0 100 100"
            className="absolute inset-0 size-full overflow-visible"
            role="img"
            aria-label="Starting odds against the share of rungs that resolved YES"
          >
            {[25, 50, 75].map((v) => (
              <g key={v}>
                <line
                  x1={v}
                  x2={v}
                  y1={0}
                  y2={100}
                  stroke="var(--line)"
                  vectorEffect="non-scaling-stroke"
                />
                <line
                  x1={0}
                  x2={100}
                  y1={v}
                  y2={v}
                  stroke="var(--line)"
                  vectorEffect="non-scaling-stroke"
                />
              </g>
            ))}
            <rect
              x={0}
              y={0}
              width={100}
              height={100}
              fill="none"
              stroke="var(--line-strong)"
              vectorEffect="non-scaling-stroke"
            />
            <line
              x1={0}
              y1={100}
              x2={100}
              y2={0}
              stroke="var(--muted-foreground)"
              strokeDasharray="4 4"
              vectorEffect="non-scaling-stroke"
            />
            <path
              d={path}
              fill="none"
              stroke="var(--yes)"
              strokeWidth={2}
              vectorEffect="non-scaling-stroke"
            />
            {filled.map((bin) => (
              <circle
                key={bin.from}
                cx={(bin.forecast as number) * 100}
                cy={100 - (bin.observed as number) * 100}
                r={2.6}
                fill="var(--yes)"
                stroke="var(--panel)"
                strokeWidth={0.8}
              >
                <title>
                  {`${bin.count} rungs priced ${formatChance(bin.forecast)} on average; ${formatChance(bin.observed)} resolved YES`}
                </title>
              </circle>
            ))}
          </svg>
        </div>
      </div>
      <figcaption className="num ml-[36px] flex max-w-[320px] justify-between text-[11px] text-muted-foreground">
        <span>0%</span>
        <span>Starting odds</span>
        <span>100%</span>
      </figcaption>
    </figure>
  );
}
