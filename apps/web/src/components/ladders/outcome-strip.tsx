import { formatSettlementValue, formatStrike, formatUsd } from "@/lib/format";
import { cn } from "@/lib/utils";

/**
 * A settled ladder at a glance: one cell per rung in strike order, YES below the settlement value
 * and NO above, with the value marked where it fell.
 */
export function OutcomeStrip({
  rungs,
  value,
  kind = "price",
  className,
}: {
  /** Ascending by strike. */
  rungs: { strike: number; outcome: "YES" | "NO" | null }[];
  value: number | null;
  /** FDV ladders show values abbreviated, like $5.18B. */
  kind?: "price" | "fdv";
  className?: string;
}) {
  const formatValue = (v: number) =>
    kind === "fdv" ? formatUsd(v, { context: "compact" }) : formatSettlementValue(v);
  // The value sits after the last rung it cleared: YES only when strictly above the strike.
  const cleared = value === null ? 0 : rungs.filter((rung) => value > rung.strike).length;
  const marker = rungs.length > 0 ? (cleared / rungs.length) * 100 : 0;
  // Keep the label inside the strip near either end.
  const shift = marker < 15 ? "0%" : marker > 85 ? "-100%" : "-50%";
  const yes = rungs.filter((rung) => rung.outcome === "YES").length;
  return (
    <figure
      className={cn("m-0 flex min-w-0 flex-col gap-1", className)}
      aria-label={
        value === null
          ? `${rungs.length} rungs, not settled`
          : `Settled at ${formatValue(value)}: ${yes} YES, ${rungs.length - yes} NO`
      }
    >
      {value !== null ? (
        <span className="relative h-4">
          <span
            className="num absolute top-0 whitespace-nowrap text-[11px] text-foreground"
            style={{ left: `${marker}%`, transform: `translateX(${shift})` }}
          >
            {formatValue(value)}
          </span>
        </span>
      ) : null}
      <span className="relative block">
        <span
          className="grid gap-0.5"
          style={{ gridTemplateColumns: `repeat(${rungs.length}, minmax(0, 1fr))` }}
        >
          {rungs.map((rung) => (
            <span
              key={rung.strike}
              className={cn(
                "h-2 first:rounded-l-sm last:rounded-r-sm",
                rung.outcome === "YES"
                  ? "bg-yes/80"
                  : rung.outcome === "NO"
                    ? "bg-no/80"
                    : "bg-track",
              )}
            />
          ))}
        </span>
        {value !== null ? (
          <span
            aria-hidden
            className="-top-1 absolute h-4 w-0.5 rounded-full bg-foreground"
            style={{ left: `calc(${marker}% - 1px)` }}
          />
        ) : null}
      </span>
      <figcaption className="num flex justify-between text-[11px] text-muted-foreground">
        <span>{formatStrike(rungs[0]?.strike, kind)}</span>
        <span>{formatStrike(rungs.at(-1)?.strike, kind)}</span>
      </figcaption>
    </figure>
  );
}
