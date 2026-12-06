import { ProbabilityBar } from "@/components/ui/outcome";
import { formatChance, formatStrike } from "@/lib/format";
import { strikeFormat } from "@/lib/ladder";
import { cn } from "@/lib/utils";
import type { ListRung } from "@/server/home";

/**
 * A live ladder in miniature, highest strike on top like the trading page: each rung's chance
 * of settling above its strike, with the spot price marked between rungs.
 */
export function MiniLadder({
  rungs,
  spot,
  asset,
  kind = "price",
}: {
  /** Ascending by strike. */
  rungs: ListRung[];
  spot: number | null;
  asset: string;
  kind?: "price" | "launch";
}) {
  const fmt = strikeFormat(kind);
  const top = [...rungs].reverse();
  // Spot sits above every rung whose strike is below it.
  const spotAfter = spot === null ? -1 : top.findIndex((rung) => rung.strike < spot);
  return (
    <ol
      className="m-0 flex list-none flex-col p-0"
      aria-label={`${asset} rungs, highest strike first`}
    >
      {top.map((rung, i) => (
        <li key={rung.strike} className="flex flex-col">
          {i === spotAfter ? <SpotLine asset={asset} spot={spot as number} /> : null}
          <div className="grid grid-cols-[64px_minmax(0,1fr)_40px] items-center gap-3 py-1.5 text-sm">
            <span className="num text-muted-foreground">{fmt.strike(rung.strike)}</span>
            {rung.yesPrice === null ? (
              <span className="h-2 rounded bg-track" />
            ) : (
              <ProbabilityBar value={rung.yesPrice} emphasis={rung.yesPrice >= 0.5} />
            )}
            <span
              className={cn("num text-right", rung.yesPrice === null && "text-muted-foreground")}
            >
              {formatChance(rung.yesPrice)}
            </span>
          </div>
        </li>
      ))}
      {spotAfter === -1 && spot !== null ? (
        <li>
          <SpotLine asset={asset} spot={spot} />
        </li>
      ) : null}
    </ol>
  );
}

function SpotLine({ asset, spot }: { asset: string; spot: number }) {
  return (
    <span className="flex items-center gap-2 py-0.5 text-[11px] text-muted-foreground">
      <span aria-hidden className="h-0 flex-1 border-line-strong border-t border-dashed" />
      <span className="num">
        {asset} now {formatStrike(spot)}
      </span>
      <span aria-hidden className="h-0 flex-1 border-line-strong border-t border-dashed" />
    </span>
  );
}
