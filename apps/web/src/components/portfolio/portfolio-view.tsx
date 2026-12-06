"use client";

import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Check, Wallet } from "lucide-react";
import Link from "next/link";
import { useNow } from "@/components/ladder/use-now";
import { Button, buttonVariants } from "@/components/ui/button";
import { Notice, Skeleton } from "@/components/ui/notice";
import { Num } from "@/components/ui/num";
import { OutcomeTag } from "@/components/ui/outcome";
import { Panel, PanelHeader } from "@/components/ui/panel";
import { Stat, StatList } from "@/components/ui/stat";
import { useTrader } from "@/components/wallet/trader";
import { usePortfolio } from "@/components/wallet/use-portfolio";
import { useWalletUi } from "@/components/wallet/wallet-provider";
import { ApiFailure, postJson } from "@/lib/api";
import { formatOdds, formatSettlementValue, formatShares, formatUsd } from "@/lib/format";
import { strikeFormat } from "@/lib/ladder";
import {
  type ActivityItem,
  type ClaimTransactions,
  type LadderPositions,
  type PositionView,
  portfolioTotals,
} from "@/lib/portfolio";
import { explorerTx, formatCountdown, formatUtc, shortAddress } from "@/lib/time";
import { cn } from "@/lib/utils";

const REFRESH_MS = 10_000;

const ACTIVITY_VERB = { buy: "Bought", sell: "Sold", claim: "Claimed" } as const;

// Phones keep position, value and result; the cost breakdown joins from sm up.
const GRID =
  "grid grid-cols-[minmax(0,1fr)_auto_auto] items-center gap-3 sm:grid-cols-[minmax(0,2.2fr)_repeat(5,minmax(0,1fr))]";

export function PortfolioView({ serverNow }: { serverNow: number }) {
  const wallet = useWalletUi();
  const now = useNow(serverNow);
  const portfolio = usePortfolio({ refetchMs: REFRESH_MS });

  if (!wallet.address) {
    return (
      <Panel className="flex flex-col items-start gap-4 p-6 sm:p-8">
        <span className="grid size-10 place-items-center rounded-full bg-raised text-muted-foreground">
          <Wallet aria-hidden className="size-5" />
        </span>
        <div className="flex flex-col gap-1">
          <h2 className="m-0 font-semibold text-lg">Connect a wallet to see your positions</h2>
          <p className="m-0 max-w-prose text-muted-foreground text-sm">
            Positions are read straight from your wallet on Solana devnet. A burner wallet comes
            with 1,000 test USDC.
          </p>
        </div>
        <Button variant="yes" onClick={() => wallet.setDialogOpen(true)}>
          Connect wallet
        </Button>
      </Panel>
    );
  }

  if (portfolio.isPending) return <PortfolioSkeleton />;
  if (portfolio.isError || !portfolio.data) {
    return (
      <Notice title="Positions are unavailable right now">
        {portfolio.error instanceof ApiFailure
          ? portfolio.error.message
          : "The devnet RPC didn't answer."}{" "}
        This page retries every few seconds.
      </Notice>
    );
  }

  const data = portfolio.data;
  const totals = portfolioTotals(data);
  // Money waiting first, then live positions, then finished ladders.
  const ladders = [...data.ladders].sort((a, b) => rank(a, now) - rank(b, now));

  return (
    <div className="flex flex-col gap-8">
      <StatList aria-label="Totals">
        <Stat label="Value">
          <Num value={totals.value}>{formatUsd(totals.value)}</Num>
        </Stat>
        <Stat label="Open P&L">
          <Num value={totals.openPnl}>
            {totals.openPnl === null ? "—" : formatUsd(totals.openPnl, { signed: true })}
          </Num>
        </Stat>
        <Stat label="Ready to claim">
          <Num value={totals.claimable} className={totals.claimable > 0 ? "text-yes" : undefined}>
            {formatUsd(totals.claimable)}
          </Num>
        </Stat>
        <Stat label="Cash">
          <Num value={wallet.balance}>
            {wallet.balance === null ? "—" : formatUsd(wallet.balance)}
          </Num>
        </Stat>
      </StatList>

      {ladders.length === 0 ? (
        <Panel className="flex flex-col items-start gap-3 p-6">
          <h2 className="m-0 font-semibold text-lg">
            {data.activity.length > 0 ? "No open positions" : "No positions yet"}
          </h2>
          <p className="m-0 text-muted-foreground text-sm">
            {data.activity.length > 0
              ? "Everything you held has settled and been claimed. Past trades are listed below."
              : "Buy YES or NO on any rung of a ladder and it shows up here."}
          </p>
          <Link href="/ladders" className={buttonVariants({ variant: "secondary" })}>
            Browse ladders
          </Link>
        </Panel>
      ) : (
        <div className="flex flex-col gap-6">
          {ladders.map((entry) => (
            <LadderCard key={entry.ladder.id} entry={entry} now={now} />
          ))}
        </div>
      )}

      {data.activity.length > 0 ? <Activity items={data.activity} /> : null}
    </div>
  );
}

function rank(entry: LadderPositions, now: number): number {
  if (entry.claimable > 0) return 0;
  if (entry.ladder.status === "settled") return 2;
  return new Date(entry.ladder.settleTime).getTime() > now ? 1 : 1.5;
}

function ladderStatus(entry: LadderPositions, now: number): string {
  const { ladder } = entry;
  if (ladder.status === "settled" && ladder.settlementValue !== null) {
    return `Settled at ${formatSettlementValue(ladder.settlementValue)}`;
  }
  if (ladder.status === "review") return "Under review";
  const left = new Date(ladder.settleTime).getTime() - now;
  return left > 0 ? `Closes in ${formatCountdown(left)}` : "Settling";
}

/** One ladder's positions. On the ladder's own page, `heading` replaces the link back to it. */
export function LadderCard({
  entry,
  now,
  heading,
}: {
  entry: LadderPositions;
  now: number;
  heading?: string;
}) {
  const { ladder, positions } = entry;
  return (
    <Panel aria-label={heading ?? ladder.title} className="overflow-hidden">
      <PanelHeader className="items-center gap-x-4 gap-y-3 py-4">
        <div className="flex min-w-0 flex-col gap-0.5">
          {heading ? (
            <h2 className="m-0 font-semibold text-base">{heading}</h2>
          ) : (
            <Link
              href={`/l/${ladder.id}`}
              className="font-semibold text-foreground no-underline hover:underline"
            >
              {ladder.kind === "launch" ? `${ladder.assetSymbol} FDV` : ladder.assetSymbol} on{" "}
              {formatUtc(ladder.settleTime)}
            </Link>
          )}
          <span className="num text-muted-foreground text-xs">{ladderStatus(entry, now)}</span>
        </div>
        {entry.claimable > 0 ? <ClaimButton entry={entry} /> : null}
      </PanelHeader>
      <div className={cn(GRID, "border-line border-b px-5 py-2.5 text-muted-foreground text-xs")}>
        <span>Position</span>
        <span className="hidden text-right sm:block">Shares</span>
        <span className="hidden text-right sm:block">Avg price</span>
        <span className="hidden text-right sm:block">Now</span>
        <span className="text-right">Value</span>
        <span className="text-right">P&L</span>
      </div>
      {positions.map((position) => (
        <PositionRow
          key={`${position.rungIndex}:${position.side}`}
          position={position}
          kind={ladder.kind}
        />
      ))}
    </Panel>
  );
}

function PositionRow({ position, kind }: { position: PositionView; kind: "price" | "launch" }) {
  const side = position.side === "YES" ? "yes" : "no";
  const average =
    position.cost !== null && position.shares > 0 ? position.cost / position.shares : null;
  const pnl =
    position.cost !== null && position.value !== null ? position.value - position.cost : null;
  const finished = position.state === "won" || position.state === "lost";
  return (
    <div
      className={cn(
        GRID,
        "border-line border-b px-5 py-3.5 text-sm last:border-b-0",
        position.state === "lost" && "text-muted-foreground",
      )}
    >
      <span className="flex min-w-0 items-center gap-2.5">
        <OutcomeTag side={side} className={position.state === "lost" ? "opacity-60" : undefined} />
        <span className="truncate">
          {position.side === "YES" ? "Above" : "At or below"}{" "}
          <Num value={position.strike}>{strikeFormat(kind).strike(position.strike)}</Num>
        </span>
      </span>
      <Num value={position.shares} className="hidden text-right sm:block">
        {formatShares(position.shares)}
      </Num>
      <Num value={average} className="hidden text-right sm:block">
        {average === null ? "—" : formatOdds(average, "detailed")}
      </Num>
      <span className="hidden text-right sm:block">
        {finished ? (
          <span className={position.state === "won" ? "text-yes" : undefined}>
            {position.state === "won" ? "Won" : "Lost"}
          </span>
        ) : position.state === "open" ? (
          <Num value={position.price}>{formatOdds(position.price, "detailed")}</Num>
        ) : (
          <span className="text-muted-foreground">
            {position.state === "review" ? "In review" : "Settling"}
          </span>
        )}
      </span>
      <Num value={position.value} className="text-right">
        {position.value === null ? "—" : formatUsd(position.value)}
      </Num>
      <Num value={pnl} className="text-right">
        {pnl === null ? "—" : formatUsd(pnl, { signed: true })}
      </Num>
    </div>
  );
}

function ClaimButton({ entry }: { entry: LadderPositions }) {
  const trader = useTrader();
  const wallet = useWalletUi();
  const queryClient = useQueryClient();
  const claim = useMutation({
    mutationFn: async () => {
      if (!trader) throw new Error("Connect a wallet first.");
      const built = await postJson<ClaimTransactions>("/api/claim", {
        ladderId: entry.ladder.id,
        trader: trader.publicKey,
      });
      const signatures: string[] = [];
      // One wallet approval per transaction; claims on many rungs can need more than one.
      for (const transaction of built.transactions) {
        signatures.push(
          await trader.signAndSend(transaction, {
            blockhash: built.blockhash,
            lastValidBlockHeight: built.lastValidBlockHeight,
          }),
        );
      }
      return { payout: built.payout, signatures };
    },
    onSettled: () => {
      wallet.refreshBalance();
      void queryClient.invalidateQueries({ queryKey: ["portfolio"] });
      // The server records the claim just after replying, so read once more for Activity.
      setTimeout(() => void queryClient.invalidateQueries({ queryKey: ["portfolio"] }), 4_000);
    },
  });

  if (claim.isSuccess) {
    return (
      <span className="flex items-center gap-2 text-sm">
        <Check aria-hidden className="size-4 text-yes" strokeWidth={2.4} />
        Claimed <Num value={claim.data.payout}>{formatUsd(claim.data.payout)}</Num>
        <a
          href={explorerTx(claim.data.signatures[0] ?? "")}
          target="_blank"
          rel="noopener"
          className="text-yes"
        >
          View
        </a>
      </span>
    );
  }
  return (
    <div className="flex flex-col items-end gap-1.5">
      <Button
        variant="yes"
        size="sm"
        disabled={claim.isPending || !trader}
        onClick={() => claim.mutate()}
      >
        {claim.isPending ? (
          "Confirm in your wallet…"
        ) : (
          <>
            Claim <Num value={entry.claimable}>{formatUsd(entry.claimable)}</Num>
          </>
        )}
      </Button>
      {claim.isError ? (
        <span role="alert" className="text-danger text-xs">
          {claim.error instanceof ApiFailure ? claim.error.message : "The claim didn't go through."}
        </span>
      ) : null}
    </div>
  );
}

function Activity({ items }: { items: ActivityItem[] }) {
  return (
    <Panel aria-label="Activity" className="overflow-hidden">
      <PanelHeader>
        <h2 className="m-0 font-semibold text-base">Activity</h2>
        <span className="text-muted-foreground text-xs">Trades and claims made on Prelist</span>
      </PanelHeader>
      <ol className="m-0 list-none p-0">
        {items.map((item) => (
          <li
            key={`${item.signature}:${item.ladderId}:${item.strike}`}
            className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 border-line border-b px-5 py-3 text-sm last:border-b-0"
          >
            <span className="flex min-w-0 items-center gap-2.5">
              <OutcomeTag side={item.side === "YES" ? "yes" : "no"} />
              <span className="truncate">
                {ACTIVITY_VERB[item.kind]}{" "}
                <Num value={item.shares}>{formatShares(item.shares)}</Num> on{" "}
                {item.strike === null ? (
                  item.title
                ) : (
                  <Num value={item.strike}>{strikeFormat(item.ladderKind).strike(item.strike)}</Num>
                )}
              </span>
            </span>
            <span className="flex items-center gap-4">
              <Num value={item.usdc} className={item.kind === "claim" ? "text-yes" : undefined}>
                {item.kind === "buy" ? formatUsd(-item.usdc) : `+${formatUsd(item.usdc)}`}
              </Num>
              <span className="num text-muted-foreground text-xs">{formatUtc(item.at)}</span>
              <a
                href={explorerTx(item.signature)}
                target="_blank"
                rel="noopener"
                className="num text-xs text-yes"
              >
                {shortAddress(item.signature)}
              </a>
            </span>
          </li>
        ))}
      </ol>
    </Panel>
  );
}

function PortfolioSkeleton() {
  return (
    <div aria-busy className="flex flex-col gap-8">
      <div className="flex flex-wrap gap-10">
        <Skeleton className="h-12 w-28" />
        <Skeleton className="h-12 w-28" />
        <Skeleton className="h-12 w-28" />
        <Skeleton className="h-12 w-28" />
      </div>
      <Skeleton className="h-56 w-full rounded-xl" />
    </div>
  );
}
