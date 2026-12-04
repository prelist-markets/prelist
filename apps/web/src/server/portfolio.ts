import "server-only";
import {
  claimTransactions,
  type MarketState,
  marginalYesPrice,
  rungMints,
  tokenBalances,
} from "@prelist/chain";
import { type Fill, fillsFor, tradableRungs } from "@prelist/db";
import { PublicKey, VersionedTransaction } from "@solana/web3.js";
import { z } from "zod";
import type { LadderView, Outcome } from "@/lib/ladder";
import type {
  ActivityItem,
  ClaimTransactions,
  LadderPositions,
  Portfolio,
  PositionView,
} from "@/lib/portfolio";
import { memo } from "./cache";
import { getChain, getDb } from "./clients";
import { getLadderView, getMarkets } from "./ladders";
import { allow, sponsorFor, sponsorSign } from "./sponsor";
import { TradeError } from "./trade";
import { isWalletAddress } from "./wallet";

const RAW = 1e6;
const ACTIVITY_LIMIT = 50;

interface MintOwner {
  ladderId: string;
  index: number;
  side: Outcome;
}

// Mints are PDAs of the market, so a market's pair never changes: derive each once per instance.
const derived = new Map<string, { yes: string; no: string }>();
function mintsOf(market: string): { yes: string; no: string } {
  let mints = derived.get(market);
  if (!mints) {
    const pair = rungMints(getChain(), new PublicKey(market));
    mints = { yes: pair.yes.toBase58(), no: pair.no.toBase58() };
    derived.set(market, mints);
  }
  return mints;
}

/** Which ladder, rung and side each Prelist outcome mint belongs to. */
const mintIndex = memo(
  30_000,
  () => "all",
  async (): Promise<Map<string, MintOwner>> => {
    const index = new Map<string, MintOwner>();
    for (const rung of await tradableRungs(getDb())) {
      const mints = mintsOf(rung.marketAddress);
      index.set(mints.yes, { ladderId: rung.ladderId, index: rung.index, side: "YES" });
      index.set(mints.no, { ladderId: rung.ladderId, index: rung.index, side: "NO" });
    }
    return index;
  },
);

function positionState(
  ladder: LadderView,
  market: MarketState | null,
  side: Outcome,
  now: number,
): Pick<PositionView, "state" | "price"> {
  if (market?.resolved && market.winner) {
    return { state: market.winner === side ? "won" : "lost", price: null };
  }
  if (ladder.status === "review") return { state: "review", price: null };
  if (!market || now / 1_000 >= market.endTs) return { state: "closed", price: null };
  const yes = marginalYesPrice(market);
  return { state: "open", price: side === "YES" ? yes : 1 - yes };
}

function positionValue(state: PositionView["state"], shares: number, price: number | null) {
  if (state === "won") return shares;
  if (state === "lost") return 0;
  if (state === "open" && price !== null) return shares * price;
  return null;
}

/** USDC paid per share for each ladder:rung:side, from buys made through Prelist. */
function averageCosts(fills: Fill[]): Map<string, number> {
  const totals = new Map<string, { usdc: bigint; shares: bigint }>();
  for (const fill of fills) {
    if (fill.kind !== "buy") continue;
    const key = `${fill.ladderId}:${fill.rungIndex}:${fill.side}`;
    const total = totals.get(key) ?? { usdc: 0n, shares: 0n };
    total.usdc += fill.usdc;
    total.shares += fill.shares;
    totals.set(key, total);
  }
  const averages = new Map<string, number>();
  for (const [key, { usdc, shares }] of totals) {
    if (shares > 0n) averages.set(key, Number(usdc) / Number(shares));
  }
  return averages;
}

/**
 * A wallet's positions, read from its token accounts on chain, with costs from the trades it made
 * through Prelist. Balances take one RPC call per 100 outcome mints, plus one market read per
 * ladder held.
 */
export const getPortfolio = memo(
  3_000,
  (owner: string) => owner,
  async (owner: string): Promise<Portfolio> => {
    const [mints, fills] = await Promise.all([mintIndex(), fillsFor(getDb(), owner)]);
    const balances = await tokenBalances(
      getChain(),
      new PublicKey(owner),
      [...mints.keys()].map((mint) => new PublicKey(mint)),
    );

    const held = new Map<string, Map<string, bigint>>();
    for (const [mint, amount] of balances) {
      const at = mints.get(mint);
      if (!at) continue;
      const ladder = held.get(at.ladderId) ?? new Map<string, bigint>();
      ladder.set(`${at.index}:${at.side}`, amount);
      held.set(at.ladderId, ladder);
    }

    const ladderIds = new Set([...held.keys(), ...fills.map((fill) => fill.ladderId)]);
    const views = new Map<string, LadderView>();
    await Promise.all(
      [...ladderIds].map(async (id) => {
        const view = await getLadderView(id);
        if (view) views.set(id, view);
      }),
    );

    const now = Date.now();
    const costs = averageCosts(fills);
    const ladders: LadderPositions[] = [];
    for (const [ladderId, holdings] of held) {
      const ladder = views.get(ladderId);
      if (!ladder) continue;
      const markets = await getMarkets(ladder);
      const positions: PositionView[] = [];
      let claimable = 0;
      ladder.rungs.forEach((rung, i) => {
        for (const side of ["YES", "NO"] as const) {
          const raw = holdings.get(`${rung.index}:${side}`);
          if (!raw) continue;
          const shares = Number(raw) / RAW;
          const { state, price } = positionState(ladder, markets[i] ?? null, side, now);
          const average = costs.get(`${ladderId}:${rung.index}:${side}`);
          if (state === "won") claimable += shares;
          positions.push({
            rungIndex: rung.index,
            strike: rung.strike,
            side,
            shares,
            cost: average === undefined ? null : average * shares,
            price,
            value: positionValue(state, shares, price),
            state,
          });
        }
      });
      ladders.push({
        ladder: {
          id: ladder.id,
          title: ladder.title,
          assetSymbol: ladder.assetSymbol,
          settleTime: ladder.settleTime,
          status: ladder.status,
          settlementValue: ladder.settlementValue,
        },
        positions,
        claimable,
      });
    }
    ladders.sort((a, b) => a.ladder.settleTime.localeCompare(b.ladder.settleTime));

    const activity: ActivityItem[] = fills
      .slice(-ACTIVITY_LIMIT)
      .reverse()
      .map((fill) => {
        const ladder = views.get(fill.ladderId);
        return {
          signature: fill.signature,
          at: fill.blockTime.toISOString(),
          kind: fill.kind,
          ladderId: fill.ladderId,
          title: ladder?.title ?? "Ladder",
          strike: ladder?.rungs.find((rung) => rung.index === fill.rungIndex)?.strike ?? null,
          side: fill.side,
          usdc: Number(fill.usdc) / RAW,
          shares: Number(fill.shares) / RAW,
        };
      });

    return { owner, at: now, ladders, activity };
  },
);

export const claimRequest = z.object({
  ladderId: z.string().uuid(),
  trader: z.string().refine(isWalletAddress, "not a wallet address"),
});

/**
 * Transactions that claim every winning rung the wallet holds on a ladder. Each claim also burns
 * that rung's losing shares. The sponsor pays fees when it can.
 */
export async function buildClaim(input: z.infer<typeof claimRequest>): Promise<ClaimTransactions> {
  if (!allow(`claim:${input.trader}`, 30, 60 * 60_000)) {
    throw new TradeError(
      "rate",
      "Too many claims from this wallet. Try again in a few minutes.",
      429,
    );
  }
  const ladder = await getLadderView(input.ladderId);
  if (!ladder) throw new TradeError("not_found", "This ladder doesn't exist.", 404);

  const trader = new PublicKey(input.trader);
  const context = getChain();
  const markets = await getMarkets(ladder);
  const balances = await tokenBalances(
    context,
    trader,
    markets.flatMap((market) => (market ? [market.yesMint, market.noMint] : [])),
  );
  const winning: PublicKey[] = [];
  let payout = 0n;
  for (const market of markets) {
    if (!market?.resolved || !market.winner) continue;
    const mint = market.winner === "YES" ? market.yesMint : market.noMint;
    const amount = balances.get(mint.toBase58()) ?? 0n;
    if (amount === 0n) continue;
    winning.push(market.address);
    payout += amount;
  }
  if (winning.length === 0) {
    throw new TradeError("nothing", "Nothing to claim on this ladder yet.", 409);
  }

  const sponsor = await sponsorFor(input.trader);
  const { blockhash, lastValidBlockHeight } =
    await context.connection.getLatestBlockhash("confirmed");
  let transactions = await claimTransactions(context, {
    trader,
    payer: sponsor?.publicKey ?? trader,
    markets: winning,
    recentBlockhash: blockhash,
  });
  if (sponsor) {
    transactions = transactions.map((encoded) => {
      const tx = VersionedTransaction.deserialize(Buffer.from(encoded, "base64"));
      sponsorSign(tx, sponsor);
      return Buffer.from(tx.serialize()).toString("base64");
    });
  }
  return {
    transactions,
    sponsored: sponsor !== null,
    blockhash,
    lastValidBlockHeight,
    payout: Number(payout) / RAW,
  };
}
