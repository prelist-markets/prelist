"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Check } from "lucide-react";
import { useEffect, useState } from "react";
import { AmountField } from "@/components/ui/amount-field";
import { Button } from "@/components/ui/button";
import { Notice, Skeleton } from "@/components/ui/notice";
import { Num } from "@/components/ui/num";
import { Panel } from "@/components/ui/panel";
import { Segmented } from "@/components/ui/segmented";
import { Row } from "@/components/ui/stat";
import { useTrader } from "@/components/wallet/trader";
import { useWalletUi } from "@/components/wallet/wallet-provider";
import { ApiFailure, getJson, postJson } from "@/lib/api";
import { formatOdds, formatPercent, formatShares, formatUsd } from "@/lib/format";
import {
  fromRaw,
  type Quote,
  type QuoteRequest,
  type RungView,
  SLIPPAGE_BPS,
  type TradeAction,
  type TradeSide,
  type TradeTransaction,
  toRawUsdc,
} from "@/lib/ladder";
import type { Portfolio } from "@/lib/portfolio";
import { explorerTx, shortAddress } from "@/lib/time";
import { cn } from "@/lib/utils";
import { useStrikeFormat } from "./strike-format";
import { useNow } from "./use-now";

const BUY_PRESETS = ["10", "25", "100"] as const;
const SELL_PRESETS = [
  { label: "25%", share: 0.25 },
  { label: "50%", share: 0.5 },
  { label: "Max", share: 1 },
] as const;
const QUOTE_REFRESH_MS = 10_000;
const HOLDINGS_REFRESH_MS = 15_000;

/** A share of a holding as an exact input string, rounded down to the token's 6 decimals. */
function shareOf(held: number, share: number): string {
  const raw = Math.floor(Math.round(held * 1e6) * share);
  return (raw / 1e6).toFixed(6).replace(/\.?0+$/, "");
}

/** pm-AMM custom errors surface in wallet errors as hex codes or names. */
function explainSendError(
  error: unknown,
  action: TradeAction,
): { slippage: boolean; message: string } {
  if (error instanceof ApiFailure)
    return { slippage: error.code === "slippage", message: error.message };
  const text = error instanceof Error ? error.message : String(error);
  if (/0x1777|slippage/i.test(text)) {
    return { slippage: true, message: "The price moved past your 1% limit before it filled." };
  }
  if (/0x1776|insufficient.*balance|insufficient funds/i.test(text)) {
    return {
      slippage: false,
      message:
        action === "sell"
          ? "Not enough shares in this wallet."
          : "Not enough test USDC or SOL in this wallet.",
    };
  }
  if (/reject|denied|cancel/i.test(text)) {
    return { slippage: false, message: "You cancelled the request in your wallet." };
  }
  if (/0x1772|expired/i.test(text)) {
    return { slippage: false, message: "Trading closed before the trade landed." };
  }
  return {
    slippage: false,
    message:
      action === "sell"
        ? "The sale didn't go through. You still hold your shares."
        : "The trade didn't go through. Nothing was spent.",
  };
}

function useDebounced<T>(value: T, ms: number): T {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setDebounced(value), ms);
    return () => clearTimeout(timer);
  }, [value, ms]);
  return debounced;
}

/** A confirmed trade as quoted: shares and USDC either way round, with the guaranteed side. */
type Fill = {
  action: TradeAction;
  signature: string;
  shares: number;
  usdc: number;
  /** Shares for a buy, USDC for a sale: the minimum the trade was allowed to fill at. */
  guaranteed: number;
};

export function TradePanel({
  ladderId,
  asset,
  rung,
  yesPrice,
  side,
  onSideChange,
}: {
  ladderId: string;
  asset: string;
  rung: RungView;
  yesPrice: number;
  side: TradeSide;
  onSideChange: (side: TradeSide) => void;
}) {
  const fmt = useStrikeFormat();
  const trader = useTrader();
  const wallet = useWalletUi();
  const queryClient = useQueryClient();
  const [action, setAction] = useState<TradeAction>("buy");
  const [buyAmount, setBuyAmount] = useState("10");
  const [sellAmount, setSellAmount] = useState("");
  const amount = action === "buy" ? buyAmount : sellAmount;
  const setAmount = action === "buy" ? setBuyAmount : setSellAmount;
  const [fill, setFill] = useState<Fill | null>(null);
  const debouncedAmount = useDebounced(amount, 350);
  const valid = toRawUsdc(debouncedAmount) !== null;
  const now = useNow(Date.now());
  const sideLabel = side.toUpperCase();

  // Shares held on this rung, from the same read the portfolio page uses.
  const portfolio = useQuery({
    queryKey: ["portfolio", wallet.address],
    queryFn: () => getJson<Portfolio>(`/api/portfolio/${wallet.address}`),
    enabled: wallet.address !== null,
    refetchInterval: HOLDINGS_REFRESH_MS,
  });
  const held =
    portfolio.data?.ladders
      .find((entry) => entry.ladder.id === ladderId)
      ?.positions.find((p) => p.rungIndex === rung.index && p.side === sideLabel)?.shares ?? 0;
  const holdingsKnown = trader !== null && portfolio.data !== undefined;

  const request: QuoteRequest = {
    ladderId,
    rungIndex: rung.index,
    side,
    action,
    amount: debouncedAmount,
    ...(trader ? { trader: trader.publicKey } : {}),
  };
  const quote = useQuery({
    // A balance change (a faucet top-up, a fill) can turn a failed quote into a good one.
    queryKey: ["quote", request, trader ? wallet.balance : null, action === "sell" ? held : null],
    queryFn: () => postJson<Quote>("/api/quote", request),
    // A sale is simulated from the trader's own shares, so it needs a wallet that holds some.
    enabled: valid && (action === "buy" || (holdingsKnown && held > 0)),
    refetchInterval: QUOTE_REFRESH_MS,
    retry: false,
  });

  const trade = useMutation({
    mutationFn: async ({ quote: accepted }: { quote: Quote; key: string }) => {
      if (!trader) throw new Error("Connect a wallet first.");
      const built = await postJson<TradeTransaction>("/api/trade", {
        ...request,
        trader: trader.publicKey,
        minOutput: accepted.minOutput,
      });
      const signature = await trader.signAndSend(built.transaction, {
        blockhash: built.blockhash,
        lastValidBlockHeight: built.lastValidBlockHeight,
      });
      const selling = accepted.action === "sell";
      return {
        action: accepted.action,
        signature,
        shares: fromRaw(selling ? accepted.amountIn : accepted.output),
        usdc: fromRaw(selling ? accepted.output : accepted.amountIn),
        guaranteed: fromRaw(accepted.minOutput),
      };
    },
    onSuccess: (result) => {
      setFill(result);
      if (result.action === "sell") setSellAmount("");
      wallet.refreshBalance();
      void queryClient.invalidateQueries({ queryKey: ["live", ladderId] });
      void queryClient.invalidateQueries({ queryKey: ["portfolio"] });
    },
    // A slippage failure means the price moved: fetch a fresh quote right away.
    onError: () => void quote.refetch(),
  });

  // A finished trade belongs to the rung, side and direction it was made on.
  const selectionKey = `${rung.index}:${side}:${action}`;
  const [shownKey, setShownKey] = useState(selectionKey);
  // A sale amount only makes sense for the holding it was taken from, so a new selection
  // starts from everything held there, once the holdings have loaded.
  const [prefillSale, setPrefillSale] = useState(false);
  if (shownKey !== selectionKey) {
    setShownKey(selectionKey);
    setFill(null);
    if (action === "sell") {
      setSellAmount("");
      setPrefillSale(true);
    }
  }
  if (prefillSale && holdingsKnown) {
    setPrefillSale(false);
    if (held > 0) setSellAmount(shareOf(held, 1));
  }

  const strike = fmt.strike(rung.strike);
  const condition =
    side === "yes" ? `${asset} settles above ${strike}` : `${asset} is at or below ${strike}`;

  if (fill) {
    return (
      <Panel aria-label="Trade filled" className="flex flex-col gap-4 border-sel-line p-5">
        <div className="flex items-center gap-3">
          <span className="grid size-9 place-items-center rounded-full bg-yes-tint text-yes">
            <Check aria-hidden className="size-[18px]" strokeWidth={2.4} />
          </span>
          <div className="flex flex-col gap-0.5">
            <p className="m-0 font-semibold text-[17px]">
              {fill.action === "buy" ? "Bought ≈ " : "Sold "}
              <Num value={fill.shares}>{formatShares(fill.shares)}</Num> {sideLabel}
            </p>
            <p className="m-0 text-muted-foreground text-sm">
              {asset} {side === "yes" ? "above" : "at or below"} {strike}
            </p>
          </div>
        </div>
        <dl className="m-0 flex flex-col gap-2.5 text-sm">
          {fill.action === "buy" ? (
            <>
              <Row label="Paid">{formatUsd(fill.usdc)}</Row>
              <Row label="Guaranteed at least">
                {formatShares(fill.guaranteed)} {sideLabel}
              </Row>
            </>
          ) : (
            <>
              <Row label="Received about">{formatUsd(fill.usdc)}</Row>
              <Row label="Guaranteed at least">{formatUsd(fill.guaranteed)}</Row>
            </>
          )}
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
          New trade
        </Button>
      </Panel>
    );
  }

  const selling = action === "sell";
  // A quote for the other direction can linger for a moment after switching.
  const q = quote.data && !quote.isError && quote.data.action === action ? quote.data : null;
  const shares = q ? fromRaw(selling ? q.amountIn : q.output) : null;
  const usdc = q ? fromRaw(selling ? q.output : q.amountIn) : null;
  const sidePrice = side === "yes" ? yesPrice : 1 - yesPrice;
  // Each rung is its own small pool, so larger trades move the price; show how much worse the
  // average is than the current price, paying more on a buy or receiving less on a sale.
  const impact =
    q && sidePrice > 0
      ? selling
        ? 1 - q.averagePrice / sidePrice
        : q.averagePrice / sidePrice - 1
      : null;
  const sendError =
    trade.isError && trade.variables?.key === selectionKey
      ? explainSendError(trade.error, action)
      : null;
  const quoteError = quote.error instanceof ApiFailure ? quote.error : null;
  const amountError =
    !valid && amount.trim() !== ""
      ? selling
        ? "Enter a number of shares, up to 6 decimals."
        : "Enter an amount in USDC, up to 6 decimals."
      : quoteError && ["amount", "balance", "shares"].includes(quoteError.code)
        ? quoteError.message
        : undefined;
  const busy = trade.isPending;
  const typed = Number(amount);
  const short = selling
    ? holdingsKnown && valid && typed > held
    : trader !== null && wallet.balance !== null && valid && typed > wallet.balance;
  const nothingToSell = selling && holdingsKnown && held === 0;

  return (
    <Panel aria-label="Trade" className="flex flex-col gap-[18px] p-5">
      <div className="flex items-start justify-between gap-3">
        <div className="flex flex-col gap-1">
          <p className="m-0 text-muted-foreground text-xs">Rung</p>
          <p className="m-0 font-semibold text-lg">
            {asset} above <span className="num">{strike}</span>
          </p>
        </div>
        {q ? (
          <span className="num pt-0.5 text-muted-foreground text-xs">
            Quote {Math.max(0, Math.round((now - q.quotedAt) / 1_000))} s old
          </span>
        ) : null}
      </div>

      <Segmented
        label="Buy or sell"
        value={action}
        onValueChange={(next) => {
          if (busy) return;
          setAction(next);
        }}
        options={[
          { value: "buy", label: "Buy" },
          { value: "sell", label: "Sell" },
        ]}
        className="grid grid-cols-2 [&>button]:w-full"
      />

      <fieldset className="m-0 grid min-w-0 grid-cols-2 gap-1 rounded-lg border-0 bg-raised p-1">
        <legend className="sr-only">Outcome</legend>
        {(["yes", "no"] as const).map((option) => {
          const active = option === side;
          const price = option === "yes" ? yesPrice : 1 - yesPrice;
          return (
            <button
              key={option}
              type="button"
              aria-pressed={active}
              disabled={busy}
              onClick={() => onSideChange(option)}
              className={cn(
                "h-11 rounded-md text-[15px] transition-[background-color,color] duration-150 ease-out",
                active
                  ? option === "yes"
                    ? "bg-yes font-semibold text-yes-ink"
                    : "bg-no font-semibold text-no-ink"
                  : "text-muted-foreground hover:text-foreground",
              )}
            >
              {option === "yes" ? "Yes" : "No"} <span className="num">{formatOdds(price)}</span>
            </button>
          );
        })}
      </fieldset>

      <div className="flex flex-col gap-2">
        <AmountField
          label={selling ? "You sell" : "You pay"}
          unit={selling ? sideLabel : "USDC"}
          hint={
            selling ? (
              holdingsKnown ? (
                <button
                  type="button"
                  className="num text-muted-foreground hover:text-foreground"
                  onClick={() => setAmount(shareOf(held, 1))}
                >
                  You hold {formatShares(held)} {sideLabel}
                </button>
              ) : undefined
            ) : trader && wallet.balance !== null ? (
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
            amountError ??
            (short
              ? selling
                ? `That's more than your ${formatShares(held)} ${sideLabel} shares.`
                : `That's more than your ${formatShares(wallet.balance)} USDC.`
              : undefined)
          }
        />
        {!selling && (short || (trader && wallet.balance === 0)) ? (
          <Button
            variant="outline"
            size="sm"
            disabled={wallet.faucetPending}
            onClick={() => void wallet.requestTestUsdc()}
          >
            {wallet.faucetPending ? "Requesting test USDC…" : "Get 1,000 test USDC"}
          </Button>
        ) : null}
        {wallet.faucetError ? (
          <p className="m-0 text-danger text-xs">{wallet.faucetError}</p>
        ) : null}
        <div className="grid grid-cols-3 gap-1.5">
          {(selling
            ? SELL_PRESETS.map((preset) => ({
                label: preset.label,
                value: shareOf(held, preset.share),
              }))
            : BUY_PRESETS.map((preset) => ({ label: preset, value: preset }))
          ).map((preset) => (
            <button
              key={preset.label}
              type="button"
              disabled={busy || (selling && held === 0)}
              onClick={() => setAmount(preset.value)}
              className={cn(
                "num h-10 rounded-md border text-sm transition-[background-color,border-color] duration-150 ease-out disabled:opacity-50",
                amount === preset.value && preset.value !== "0"
                  ? "border-sel-line bg-sel"
                  : "border-line hover:border-line-strong",
              )}
            >
              {preset.label}
            </button>
          ))}
        </div>
      </div>

      {nothingToSell ? (
        <Notice title={`You hold no ${sideLabel} shares on this rung`}>
          Buy some first, or switch to the side you hold.
        </Notice>
      ) : null}
      {quoteError && !amountError ? <Notice title={quoteError.message} /> : null}

      <dl className="m-0 flex flex-col gap-2.5 text-sm" aria-busy={quote.isFetching}>
        {q && shares !== null && usdc !== null && selling ? (
          <>
            <Row label="Average price">{formatOdds(q.averagePrice, "detailed")}</Row>
            <Row label="Price impact">
              <span className={impact !== null && impact > 0.05 ? "text-foreground" : undefined}>
                {formatPercent((impact ?? 0) * 100, { signed: true })}
              </span>
            </Row>
            <Row label="Fee, 2%">{formatUsd(q.feeUsdc)}</Row>
            <Row label={`Minimum, ${SLIPPAGE_BPS / 100}% slippage`}>
              {formatUsd(fromRaw(q.minOutput))}
            </Row>
            <Row label="Still held after">
              {formatShares(Math.max(0, held - shares))} {sideLabel}
            </Row>
            <div className="flex items-baseline justify-between gap-3 border-line border-t pt-3">
              <dt>You receive</dt>
              <dd className="num m-0 font-medium">{formatUsd(usdc)}</dd>
            </div>
          </>
        ) : q && shares !== null ? (
          <>
            <Row label="Average price">{formatOdds(q.averagePrice, "detailed")}</Row>
            <Row label="Price impact">
              <span className={impact !== null && impact > 0.05 ? "text-foreground" : undefined}>
                {formatPercent((impact ?? 0) * 100, { signed: true })}
              </span>
            </Row>
            <Row label="Fee, 2%">{formatUsd(q.feeUsdc)}</Row>
            <Row label="Shares">
              {formatShares(shares)} {sideLabel}
            </Row>
            <Row label={`Minimum, ${SLIPPAGE_BPS / 100}% slippage`}>
              {formatShares(fromRaw(q.minOutput))} {sideLabel}
            </Row>
            <div className="flex items-baseline justify-between gap-3 border-line border-t pt-3">
              <dt>Pays if {condition}</dt>
              <dd className={cn("num m-0 font-medium", side === "yes" ? "text-yes" : "text-no")}>
                {formatUsd(shares)}
              </dd>
            </div>
          </>
        ) : valid && !quoteError && !nothingToSell && (!selling || trader) ? (
          <>
            <Skeleton className="h-4 w-full" />
            <Skeleton className="h-4 w-full" />
            <Skeleton className="h-4 w-full" />
            <Skeleton className="h-4 w-full" />
          </>
        ) : null}
      </dl>

      {sendError ? (
        <Notice
          title={
            sendError.slippage
              ? selling
                ? "Sale cancelled, shares kept"
                : "Trade cancelled, nothing spent"
              : selling
                ? "Sale failed"
                : "Trade failed"
          }
        >
          {sendError.message}
          {sendError.slippage ? " Review the new quote and try again." : null}
        </Notice>
      ) : null}

      {trader ? (
        <Button
          variant={side}
          size="lg"
          disabled={!q || busy || short || nothingToSell}
          onClick={() => q && trade.mutate({ quote: q, key: selectionKey })}
        >
          {busy
            ? "Confirm in your wallet…"
            : q && shares !== null && usdc !== null
              ? selling
                ? `Sell ${formatShares(shares)} ${sideLabel} for ${formatUsd(usdc)}`
                : `Buy ${formatShares(shares)} ${sideLabel} for ${formatUsd(usdc)}`
              : `${selling ? "Sell" : "Buy"} ${sideLabel}`}
        </Button>
      ) : (
        <Button variant={side} size="lg" onClick={() => wallet.setDialogOpen(true)}>
          {selling ? "Connect a wallet to sell" : "Connect a wallet to buy"}
        </Button>
      )}
      <p className="m-0 text-muted-foreground text-xs leading-normal">
        {selling
          ? "The quote is simulated on-chain. If the sale would pay more than 1% less, it cancels and you keep your shares."
          : "The quote is simulated on-chain. If the fill would be more than 1% worse, the trade cancels and nothing is spent."}
      </p>
    </Panel>
  );
}
