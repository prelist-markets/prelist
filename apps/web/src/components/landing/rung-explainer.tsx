"use client";

import { useState } from "react";
import { Segmented } from "@/components/ui/segmented";
import { formatChance, formatOdds, formatShares, formatStrike, formatUsd } from "@/lib/format";
import type { TradeSide } from "@/lib/ladder";
import { cn } from "@/lib/utils";

export interface ExplainerRung {
  strike: number;
  /** YES price, 0–1. */
  yesPrice: number;
}

const AMOUNTS = [10, 50, 100] as const;

/**
 * Teaches one rung by doing: pick a strike and a side, and see what the price says and what the
 * trade pays either way. Plain arithmetic at the shown price, before fees and price impact.
 */
export function RungExplainer({
  asset,
  when,
  rungs,
}: {
  asset: string;
  /** When the ladder settles, e.g. "16:00 UTC on Sun 6 Dec". */
  when: string;
  /** Ascending by strike, all priced. */
  rungs: ExplainerRung[];
}) {
  // Open on the rung closest to a coin flip: the most instructive one.
  const [index, setIndex] = useState(() =>
    rungs.reduce(
      (best, rung, i) =>
        Math.abs(rung.yesPrice - 0.5) < Math.abs((rungs[best]?.yesPrice ?? 0) - 0.5) ? i : best,
      0,
    ),
  );
  const [side, setSide] = useState<TradeSide>("yes");
  const [amount, setAmount] = useState<(typeof AMOUNTS)[number]>(10);

  const rung = rungs[index];
  if (!rung) return null;
  const price = side === "yes" ? rung.yesPrice : 1 - rung.yesPrice;
  const shares = amount / price;
  const strike = formatStrike(rung.strike);
  const above = `${asset} settles above ${strike}`;
  const notAbove = `${asset} settles at or below ${strike}`;
  const [win, lose] = side === "yes" ? [above, notAbove] : [notAbove, above];

  return (
    <div className="grid gap-6 lg:grid-cols-[minmax(0,0.9fr)_minmax(0,1.1fr)] lg:gap-10">
      <fieldset className="m-0 flex min-w-0 flex-col gap-1 border-0 p-0">
        <legend className="mb-3 text-muted-foreground text-sm">
          1. Pick a rung: will {asset} be above this price at {when}?
        </legend>
        {[...rungs].reverse().map((r) => {
          const i = rungs.indexOf(r);
          const selected = i === index;
          return (
            <button
              key={r.strike}
              type="button"
              aria-pressed={selected}
              onClick={() => setIndex(i)}
              className={cn(
                "grid grid-cols-[72px_minmax(0,1fr)_48px] items-center gap-3 rounded-md border px-3 py-2 text-left text-sm transition-[background-color,border-color] duration-150 ease-out",
                selected ? "border-sel-line bg-sel" : "border-transparent hover:bg-raised",
              )}
            >
              <span className="num">{formatStrike(r.strike)}</span>
              <span aria-hidden className="block h-2 overflow-hidden rounded bg-track">
                <span
                  className={cn("block h-full rounded bg-yes", selected ? "" : "opacity-55")}
                  style={{ width: `${(r.yesPrice * 100).toFixed(1)}%` }}
                />
              </span>
              <span className="num text-right">{formatChance(r.yesPrice)}</span>
            </button>
          );
        })}
      </fieldset>

      <div className="flex min-w-0 flex-col gap-5">
        <p className="m-0 text-balance text-[19px] leading-snug">
          Traders put a{" "}
          <span className="num font-semibold text-yes">{formatChance(rung.yesPrice)}</span> chance
          on {asset} settling above <span className="num">{strike}</span>. A YES share costs{" "}
          <span className="num">{formatOdds(rung.yesPrice)}</span> and a NO share{" "}
          <span className="num">{formatOdds(1 - rung.yesPrice)}</span>; the winning side pays $1.
        </p>

        <div className="flex flex-col gap-2.5">
          <span className="text-muted-foreground text-sm">2. Choose a side and an amount</span>
          <div className="flex flex-wrap gap-3">
            <Segmented
              label="Side"
              value={side}
              onValueChange={setSide}
              options={[
                { value: "yes", label: "Yes" },
                { value: "no", label: "No" },
              ]}
            />
            <Segmented
              label="Amount in test USDC"
              value={String(amount) as `${(typeof AMOUNTS)[number]}`}
              onValueChange={(v) => setAmount(Number(v) as (typeof AMOUNTS)[number])}
              options={AMOUNTS.map((a) => ({ value: String(a) as `${typeof a}`, label: `$${a}` }))}
            />
          </div>
        </div>

        <p className="m-0 text-muted-foreground text-sm">
          <span className="num text-foreground">{formatUsd(amount)}</span> buys about{" "}
          <span className="num text-foreground">{formatShares(shares)}</span> {side.toUpperCase()}{" "}
          shares at <span className="num">{formatOdds(price)}</span> each.
        </p>

        <dl className="m-0 grid gap-2 sm:grid-cols-2">
          <Outcome tone={side} label={`If ${win}`} paid={shares} amount={amount} />
          <Outcome tone="none" label={`If ${lose}`} paid={0} amount={amount} />
        </dl>
        <p className="m-0 text-muted-foreground text-xs">
          At the price shown, before fees and the price moving as you buy. Prelist runs on Solana
          devnet with free test USDC.
        </p>
      </div>
    </div>
  );
}

function Outcome({
  tone,
  label,
  paid,
  amount,
}: {
  tone: TradeSide | "none";
  label: string;
  paid: number;
  amount: number;
}) {
  return (
    <div
      className={cn(
        "flex flex-col gap-1 rounded-lg border px-4 py-3",
        tone === "yes" && "border-yes/30 bg-yes-tint",
        tone === "no" && "border-no/30 bg-no-tint",
        tone === "none" && "border-line bg-raised",
      )}
    >
      <dt className="text-muted-foreground text-xs">{label}</dt>
      <dd className="m-0 flex items-baseline gap-2">
        <span className="num text-[22px] leading-tight">{formatUsd(paid)}</span>
        <span className="num text-muted-foreground text-sm">
          {formatUsd(paid - amount, { signed: true })}
        </span>
      </dd>
    </div>
  );
}
