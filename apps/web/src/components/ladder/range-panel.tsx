"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Check } from "lucide-react";
import { useEffect, useState } from "react";
import { AmountField } from "@/components/ui/amount-field";
import { Button } from "@/components/ui/button";
import { Notice, Skeleton } from "@/components/ui/notice";
import { Num } from "@/components/ui/num";
import { Panel } from "@/components/ui/panel";
import { Row } from "@/components/ui/stat";
import { useTrader } from "@/components/wallet/trader";
import { useWalletUi } from "@/components/wallet/wallet-provider";
import { ApiFailure, postJson } from "@/lib/api";
import { formatChance, formatShares, formatUsd } from "@/lib/format";
import {
  fromRaw,
  type RangeQuote,
  type RangeQuoteRequest,
  type RungView,
  SLIPPAGE_BPS,
  type TradeTransaction,
  toRawUsdc,
} from "@/lib/ladder";
import { explorerTx, shortAddress } from "@/lib/time";
import { cn } from "@/lib/utils";
import { useStrikeFormat } from "./strike-format";

const PRESETS = ["10", "25", "100"] as const;
const QUOTE_REFRESH_MS = 10_000;

function useDebounced<T>(value: T, ms: number): T {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setDebounced(value), ms);
    return () => clearTimeout(timer);
  }, [value, ms]);
  return debounced;
}

function sendErrorMessage(error: unknown): { slippage: boolean; message: string } {
  if (error instanceof ApiFailure) {
    return { slippage: error.code === "slippage", message: error.message };
  }
  const text = error instanceof Error ? error.message : String(error);
  if (/0x1777|slippage/i.test(text)) {
    return { slippage: true, message: "A price moved past your 1% limit before it filled." };
  }
  if (/reject|denied|cancel/i.test(text)) {
    return { slippage: false, message: "You cancelled the request in your wallet." };
  }
  if (/insufficient/i.test(text)) {
    return { slippage: false, message: "Not enough test USDC in this wallet." };
  }
  return { slippage: false, message: "The range bet didn't go through. Nothing was spent." };
}

type Fill = { signature: string; paid: number; inside: number };

/**
 * A bet that the value settles inside two strikes: YES on the lower rung and NO on the upper one,
 * bought together in one transaction. Inside the range both pay; outside, one does.
 */
export function RangePanel({
  ladderId,
  asset,
  rungs,
  prices,
  lowerIndex,
  upperIndex,
  onChange,
}: {
  ladderId: string;
  asset: string;
  /** Ascending by strike. */
  rungs: RungView[];
  /** Live YES price by rung index. */
  prices: Map<number, number>;
  lowerIndex: number;
  upperIndex: number;
  onChange: (lowerIndex: number, upperIndex: number) => void;
}) {
  const fmt = useStrikeFormat();
  const trader = useTrader();
  const wallet = useWalletUi();
  const queryClient = useQueryClient();
  const [amount, setAmount] = useState("10");
  const [fill, setFill] = useState<Fill | null>(null);
  const debounced = useDebounced(amount, 350);
  const valid = toRawUsdc(debounced) !== null;

  const lower = rungs.find((rung) => rung.index === lowerIndex);
  const upper = rungs.find((rung) => rung.index === upperIndex);
  const lowerYes = prices.get(lowerIndex) ?? null;
  const upperYes = prices.get(upperIndex) ?? null;
  const chance = lowerYes !== null && upperYes !== null ? Math.max(0, lowerYes - upperYes) : null;

  const request: RangeQuoteRequest = {
    ladderId,
    lowerIndex,
    upperIndex,
    amount: debounced,
    ...(trader ? { trader: trader.publicKey } : {}),
  };
  const quote = useQuery({
    queryKey: ["range-quote", request, trader ? wallet.balance : null],
    queryFn: () => postJson<RangeQuote>("/api/range/quote", request),
    enabled: valid && lower !== undefined && upper !== undefined,
    refetchInterval: QUOTE_REFRESH_MS,
    retry: false,
  });

  const selectionKey = `${lowerIndex}:${upperIndex}`;
  const trade = useMutation({
    mutationFn: async ({ quote: accepted }: { quote: RangeQuote; key: string }) => {
      if (!trader) throw new Error("Connect a wallet first.");
      const built = await postJson<TradeTransaction>("/api/range/trade", {
        ...request,
        trader: trader.publicKey,
        lowerAmount: accepted.lowerAmount,
        upperAmount: accepted.upperAmount,
        lowerMinOutput: accepted.lowerMinOutput,
        upperMinOutput: accepted.upperMinOutput,
      });
      const signature = await trader.signAndSend(built.transaction, {
        blockhash: built.blockhash,
        lastValidBlockHeight: built.lastValidBlockHeight,
      });
      return {
        signature,
        paid: fromRaw(accepted.amountIn),
        inside: fromRaw(accepted.lowerShares) + fromRaw(accepted.upperShares),
      };
    },
    onSuccess: (result) => {
      setFill(result);
      wallet.refreshBalance();
      void queryClient.invalidateQueries({ queryKey: ["live", ladderId] });
      void queryClient.invalidateQueries({ queryKey: ["portfolio"] });
      // The server records the fill just after replying, so read once more for the position.
      setTimeout(() => void queryClient.invalidateQueries({ queryKey: ["portfolio"] }), 4_000);
    },
    onError: () => void quote.refetch(),
  });

  if (!lower || !upper) return null;
  const range = fmt.range(lower.strike, upper.strike);
  const between = `${fmt.strike(lower.strike)} and ${fmt.strike(upper.strike)}`;

  if (fill) {
    return (
      <Panel aria-label="Range bet filled" className="flex flex-col gap-4 border-sel-line p-5">
        <div className="flex items-center gap-3">
          <span className="grid size-9 place-items-center rounded-full bg-yes-tint text-yes">
            <Check aria-hidden className="size-[18px]" strokeWidth={2.4} />
          </span>
          <div className="flex flex-col gap-0.5">
            <p className="m-0 font-semibold text-[17px]">Range bet placed</p>
            <p className="m-0 text-muted-foreground text-sm">
              {asset} between <span className="num">{between}</span>
            </p>
          </div>
        </div>
        <dl className="m-0 flex flex-col gap-2.5 text-sm">
          <Row label="Paid">{formatUsd(fill.paid)}</Row>
          <Row label="Pays about, inside the range">{formatUsd(fill.inside)}</Row>
          <Row label="Transaction">
            <a
              href={explorerTx(fill.signature)}
              target="_blank"
              rel="noopener"
              className="text-yes"
            >
              {shortAddress(fill.signature)}
            </a>
          </Row>
        </dl>
        <Button variant="secondary" onClick={() => setFill(null)}>
          New range bet
        </Button>
      </Panel>
    );
  }

  const q = quote.data && !quote.isError ? quote.data : null;
  const quoteError = quote.error instanceof ApiFailure ? quote.error : null;
  const busy = trade.isPending;
  const typed = Number(amount);
  const short = trader !== null && wallet.balance !== null && valid && typed > wallet.balance;
  const sendError =
    trade.isError && trade.variables?.key === selectionKey ? sendErrorMessage(trade.error) : null;
  const paid = q ? fromRaw(q.amountIn) : null;
  const lowerShares = q ? fromRaw(q.lowerShares) : null;
  const upperShares = q ? fromRaw(q.upperShares) : null;

  const strikeSelect = (
    label: string,
    value: number,
    options: RungView[],
    onPick: (index: number) => void,
  ) => (
    <label className="flex min-w-0 flex-1 flex-col gap-1.5">
      <span className="text-muted-foreground text-xs">{label}</span>
      <select
        value={value}
        disabled={busy}
        onChange={(event) => onPick(Number(event.target.value))}
        className="num h-11 rounded-md border border-line-strong bg-panel px-3 text-[15px] text-foreground"
      >
        {options.map((rung) => (
          <option key={rung.index} value={rung.index}>
            {fmt.strike(rung.strike)}
          </option>
        ))}
      </select>
    </label>
  );

  return (
    <Panel aria-label="Range bet" className="flex flex-col gap-[18px] p-5">
      <div className="flex flex-col gap-1">
        <p className="m-0 text-muted-foreground text-xs">Range</p>
        <p className="m-0 font-semibold text-lg">
          {asset} between <span className="num">{between}</span>
        </p>
        {chance !== null ? (
          <p className="m-0 text-muted-foreground text-sm">
            <span className="num text-foreground">{formatChance(chance)}</span> chance, from the
            rung prices
          </p>
        ) : null}
      </div>

      <div className="flex gap-3">
        {strikeSelect("Above", lowerIndex, rungs.slice(0, -1), (index) => {
          const next = rungs.find((r) => r.index === index);
          const keep = next && upper.strike > next.strike;
          const above = rungs.find((r) => next && r.strike > next.strike);
          onChange(index, keep ? upperIndex : (above?.index ?? upperIndex));
        })}
        {strikeSelect(
          "At or below",
          upperIndex,
          rungs.filter((rung) => rung.strike > lower.strike),
          (index) => onChange(lowerIndex, index),
        )}
      </div>

      <div className="flex flex-col gap-2">
        <AmountField
          label="You pay"
          unit="USDC"
          hint={
            trader && wallet.balance !== null ? (
              <button
                type="button"
                className="num text-muted-foreground hover:text-foreground"
                onClick={() => setAmount(String(Math.floor(wallet.balance ?? 0)))}
              >
                Balance {formatShares(wallet.balance)}
              </button>
            ) : undefined
          }
          value={amount}
          onValueChange={setAmount}
          error={
            !valid && amount.trim() !== ""
              ? "Enter an amount in USDC, up to 6 decimals."
              : quoteError && ["amount", "balance"].includes(quoteError.code)
                ? quoteError.message
                : short
                  ? `That's more than your ${formatShares(wallet.balance)} USDC.`
                  : undefined
          }
        />
        <div className="grid grid-cols-3 gap-1.5">
          {PRESETS.map((preset) => (
            <button
              key={preset}
              type="button"
              disabled={busy}
              onClick={() => setAmount(preset)}
              className={cn(
                "num h-10 rounded-md border text-sm transition-[background-color,border-color] duration-150 ease-out",
                amount === preset
                  ? "border-sel-line bg-sel"
                  : "border-line hover:border-line-strong",
              )}
            >
              {preset}
            </button>
          ))}
        </div>
      </div>

      {quoteError && !["amount", "balance"].includes(quoteError.code) ? (
        <Notice title={quoteError.message} />
      ) : null}

      {q && paid !== null && lowerShares !== null && upperShares !== null ? (
        <>
          <dl className="m-0 flex flex-col gap-2.5 text-sm" aria-busy={quote.isFetching}>
            <Row label={`YES above ${fmt.strike(lower.strike)}`}>
              {formatShares(lowerShares)} for {formatUsd(fromRaw(q.lowerAmount))}
            </Row>
            <Row label={`NO at or below ${fmt.strike(upper.strike)}`}>
              {formatShares(upperShares)} for {formatUsd(fromRaw(q.upperAmount))}
            </Row>
            <Row label="Fee, 2%">{formatUsd(q.feeUsdc)}</Row>
          </dl>
          <dl className="m-0 grid gap-1.5 text-sm">
            <Payout
              label={`Inside ${range}`}
              value={lowerShares + upperShares}
              paid={paid}
              strong
            />
            <Payout
              label={`At or below ${fmt.strike(lower.strike)}`}
              value={upperShares}
              paid={paid}
            />
            <Payout label={`Above ${fmt.strike(upper.strike)}`} value={lowerShares} paid={paid} />
          </dl>
        </>
      ) : valid && !quoteError ? (
        <div className="flex flex-col gap-2.5">
          <Skeleton className="h-4 w-full" />
          <Skeleton className="h-4 w-full" />
          <Skeleton className="h-16 w-full" />
        </div>
      ) : null}

      {sendError ? (
        <Notice
          title={sendError.slippage ? "Range bet cancelled, nothing spent" : "Range bet failed"}
        >
          {sendError.message}
          {sendError.slippage ? " Review the new quote and try again." : null}
        </Notice>
      ) : null}

      {trader ? (
        <Button
          variant="yes"
          size="lg"
          disabled={!q || busy || short}
          onClick={() => q && trade.mutate({ quote: q, key: selectionKey })}
        >
          {busy
            ? "Confirm in your wallet…"
            : paid !== null
              ? `Buy the range for ${formatUsd(paid)}`
              : "Buy the range"}
        </Button>
      ) : (
        <Button variant="yes" size="lg" onClick={() => wallet.setDialogOpen(true)}>
          Connect a wallet to buy
        </Button>
      )}
      <p className="m-0 text-muted-foreground text-xs leading-normal">
        Both rungs fill in one transaction or neither does, each within {SLIPPAGE_BPS / 100}% of the
        quote.
      </p>
    </Panel>
  );
}

function Payout({
  label,
  value,
  paid,
  strong = false,
}: {
  label: string;
  value: number;
  paid: number;
  strong?: boolean;
}) {
  return (
    <div
      className={cn(
        "flex items-baseline justify-between gap-3 rounded-md px-3 py-2",
        strong ? "bg-yes-tint" : "bg-raised",
      )}
    >
      <dt className={strong ? "text-foreground" : "text-muted-foreground"}>{label}</dt>
      <dd className="m-0 flex items-baseline gap-2">
        <Num value={value} className={strong ? "font-medium text-yes" : undefined}>
          {formatUsd(value)}
        </Num>
        <Num value={value - paid} className="text-muted-foreground text-xs">
          {formatUsd(value - paid, { signed: true })}
        </Num>
      </dd>
    </div>
  );
}
