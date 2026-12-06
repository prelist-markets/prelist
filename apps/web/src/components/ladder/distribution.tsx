import type { PriceRange } from "@prelist/core";
import { formatChance } from "@/lib/format";
import { type StrikeFormat, strikeFormat } from "@/lib/ladder";
import { cn } from "@/lib/utils";

export function rangeLabel(range: PriceRange, fmt: StrikeFormat = strikeFormat("price")): string {
  return fmt.range(range.lower, range.upper);
}

export function rangeContains(range: PriceRange, value: number): boolean {
  return (
    (range.lower === null || value > range.lower) && (range.upper === null || value <= range.upper)
  );
}

/** Chance of each price range, from neighbouring rung prices (market rules 6.1). */
export function Distribution({
  ranges,
  spot,
  onPick,
  picked = null,
  fmt = strikeFormat("price"),
}: {
  ranges: PriceRange[];
  spot: number | null;
  /** Called with a bounded range when its bar is chosen, to bet on it. */
  onPick?: (range: PriceRange) => void;
  /** The range currently being bet on, outlined. */
  picked?: { lower: number | null; upper: number | null } | null;
  /** FDV labels on a launch ladder. */
  fmt?: StrikeFormat;
}) {
  const peak = Math.max(...ranges.map((r) => r.probability), 0.0001);
  const columns = { gridTemplateColumns: `repeat(${ranges.length}, minmax(0, 1fr))` };
  return (
    <div className="overflow-x-auto">
      <figure className="m-0 flex min-w-[560px] flex-col">
        <div className="grid h-44 items-end gap-2" style={columns}>
          {ranges.map((range) => {
            const current = spot !== null && rangeContains(range, spot);
            const bounded = range.lower !== null && range.upper !== null;
            const isPicked =
              picked !== null && picked.lower === range.lower && picked.upper === range.upper;
            const bar = (
              <>
                <span
                  className={cn(
                    "num text-center text-[13px]",
                    current || isPicked ? "text-foreground" : "text-muted-foreground",
                  )}
                >
                  {formatChance(range.probability)}
                </span>
                <span
                  className={cn(
                    "block rounded-t-[3px] bg-yes transition-[height,opacity] duration-500 ease-out-expo",
                    current || isPicked ? "opacity-100" : "opacity-40",
                    onPick && bounded && "group-hover:opacity-80",
                    isPicked && "outline outline-2 outline-offset-2 outline-yes",
                  )}
                  style={{ height: `${Math.max(2, (range.probability / peak) * 132)}px` }}
                />
              </>
            );
            return onPick && bounded ? (
              <button
                key={rangeLabel(range, fmt)}
                type="button"
                onClick={() => onPick(range)}
                aria-label={`Bet on ${rangeLabel(range, fmt)}, ${formatChance(range.probability)}`}
                aria-pressed={isPicked}
                className="group flex h-full cursor-pointer flex-col justify-end gap-1.5"
              >
                {bar}
              </button>
            ) : (
              <div
                key={rangeLabel(range, fmt)}
                className="flex h-full flex-col justify-end gap-1.5"
              >
                {bar}
              </div>
            );
          })}
        </div>
        <figcaption className="grid gap-2 border-line-strong border-t pt-2" style={columns}>
          {ranges.map((range) => (
            <span
              key={rangeLabel(range, fmt)}
              className="num text-center text-muted-foreground text-xs"
            >
              {rangeLabel(range, fmt)}
            </span>
          ))}
        </figcaption>
      </figure>
    </div>
  );
}
