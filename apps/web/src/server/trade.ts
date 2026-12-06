import "server-only";
import {
  ChainError,
  minimumOutput,
  quoteSwap,
  SWAP_FEE_BPS,
  swapInstructions,
  tokenBalances,
  unsignedTransaction,
} from "@prelist/chain";
import { PublicKey, VersionedTransaction } from "@solana/web3.js";
import { z } from "zod";
import {
  isTradable,
  type LadderView,
  type Quote,
  SLIPPAGE_BPS,
  type TradeTransaction,
  toRawUsdc,
} from "@/lib/ladder";
import { getChain, keeperAuthority } from "./clients";
import { getLadderView, getMarkets } from "./ladders";
import { allow, getSponsor, sponsorFor, sponsorSign } from "./sponsor";

/** Error with a stable code and a message written for the trader. */
export class TradeError extends Error {
  constructor(
    readonly code: string,
    message: string,
    readonly status = 400,
  ) {
    super(message);
  }
}

export const RAW = 1_000_000n;
export const MAX_TRADE_USDC = 10_000n * RAW;
/** Below this a sale returns fractions of a cent, mostly lost to rounding. */
const MIN_SELL_SHARES = RAW / 100n;

export const publicKey = z.string().refine((value) => {
  try {
    return PublicKey.isOnCurve(new PublicKey(value));
  } catch {
    return false;
  }
}, "not a wallet address");

export const quoteRequest = z.object({
  ladderId: z.string().uuid(),
  rungIndex: z.number().int().min(0).max(31),
  side: z.enum(["yes", "no"]),
  action: z.enum(["buy", "sell"]).default("buy"),
  amount: z.string().max(20),
  trader: publicKey.optional(),
});

export const tradeRequest = quoteRequest.extend({
  trader: publicKey,
  minOutput: z.string().regex(/^[1-9]\d{0,18}$/),
});

interface Resolved {
  ladder: LadderView;
  swap: Omit<Parameters<typeof swapInstructions>[1], "minOutput" | "trader">;
}

async function resolveSwap(input: z.infer<typeof quoteRequest>): Promise<Resolved> {
  const ladder = await getLadderView(input.ladderId);
  if (!ladder) throw new TradeError("not_found", "This ladder doesn't exist.", 404);
  if (!isTradable(ladder, Date.now())) {
    throw new TradeError("closed", "Trading on this ladder has closed.", 409);
  }
  const position = ladder.rungs.findIndex((rung) => rung.index === input.rungIndex);
  const rung = ladder.rungs[position];
  if (!rung) throw new TradeError("not_found", "This rung doesn't exist.", 404);

  const sell = input.action === "sell";
  const amountIn = toRawUsdc(input.amount);
  if (sell) {
    if (amountIn === null) throw new TradeError("amount", "Enter a number of shares.");
    if (amountIn < MIN_SELL_SHARES) {
      throw new TradeError("amount", "The smallest sale is 0.01 shares.");
    }
    if (!input.trader) throw new TradeError("wallet", "Connect a wallet to sell.", 401);
  } else {
    if (amountIn === null) throw new TradeError("amount", "Enter an amount in USDC.");
    if (amountIn < RAW) throw new TradeError("amount", "The smallest trade is 1 USDC.");
    if (amountIn > MAX_TRADE_USDC) {
      throw new TradeError("amount", "The largest trade is 10,000 USDC.");
    }
  }

  const market = (await getMarkets(ladder))[position];
  if (!market || market.resolved) {
    throw new TradeError("closed", "This rung is no longer trading.", 409);
  }

  if (sell && input.trader) {
    // Checked up front: a failed simulation can't say which token was short.
    const mint = input.side === "yes" ? market.yesMint : market.noMint;
    const held = (await tokenBalances(getChain(), new PublicKey(input.trader), [mint])).get(
      mint.toBase58(),
    );
    if ((held ?? 0n) < amountIn) {
      throw new TradeError(
        "shares",
        `You hold ${formatRaw(held ?? 0n)} ${input.side.toUpperCase()} shares on this rung.`,
      );
    }
  }

  const direction = sell
    ? input.side === "yes"
      ? "yesToUsdc"
      : "noToUsdc"
    : input.side === "yes"
      ? "usdcToYes"
      : "usdcToNo";
  return {
    ladder,
    swap: {
      market: market.address,
      marketAuthority: market.authority,
      yesMint: market.yesMint,
      noMint: market.noMint,
      direction,
      amountIn,
    },
  };
}

function formatRaw(raw: bigint): string {
  const whole = raw / RAW;
  const cents = ((raw % RAW) / 10_000n).toString().padStart(2, "0");
  return `${whole.toLocaleString("en-US")}.${cents}`;
}

export function explain(error: unknown, action: "buy" | "sell"): never {
  if (error instanceof TradeError) throw error;
  if (error instanceof ChainError) {
    if (error.is("insufficientBalance") || error.logs.some((l) => /insufficient funds/i.test(l))) {
      throw new TradeError(
        action === "sell" ? "shares" : "balance",
        action === "sell"
          ? "Not enough shares in this wallet."
          : "Not enough test USDC in this wallet.",
      );
    }
    if (error.is("marketExpired")) {
      throw new TradeError("closed", "Trading on this ladder has closed.", 409);
    }
    if (error.is("insufficientLiquidity")) {
      throw new TradeError("liquidity", "Not enough liquidity on this rung for that amount.");
    }
  }
  console.error("trade route failed", error);
  throw new TradeError("unavailable", "Quotes are unavailable right now. Try again shortly.", 503);
}

/**
 * Exact quote from simulating the swap on devnet. Before a wallet connects it simulates as the
 * keeper, which holds test USDC; the output depends only on the market, not on who trades.
 */
export async function quoteTrade(input: z.infer<typeof quoteRequest>): Promise<Quote> {
  try {
    const { swap } = await resolveSwap(input);
    const trader = input.trader ? new PublicKey(input.trader) : keeperAuthority();
    // A new wallet may hold no SOL: simulate with the sponsor paying, as the real trade will.
    const payer = input.trader ? getSponsor()?.publicKey : undefined;
    const quote = await quoteSwap(getChain(), { ...swap, trader, ...(payer ? { payer } : {}) });
    if (quote.output <= 0n) throw new TradeError("liquidity", "This amount is too small to fill.");
    const base = {
      action: input.action,
      amountIn: swap.amountIn.toString(),
      output: quote.output.toString(),
      minOutput: minimumOutput(quote, SLIPPAGE_BPS).toString(),
      slippageBps: SLIPPAGE_BPS,
      quotedAt: Date.now(),
    };
    const feeBps = BigInt(SWAP_FEE_BPS);
    if (input.action === "sell") {
      // The fee comes off the curve's USDC output, so the net output is 98% of the gross.
      const fee = (quote.output * feeBps) / (10_000n - feeBps);
      return {
        ...base,
        feeUsdc: Number(fee) / 1e6,
        averagePrice: Number(quote.output) / Number(swap.amountIn),
      };
    }
    // On a buy the fee comes off the USDC going in.
    const fee = (swap.amountIn * feeBps) / 10_000n;
    return {
      ...base,
      feeUsdc: Number(fee) / 1e6,
      averagePrice: Number(swap.amountIn - fee) / Number(quote.output),
    };
  } catch (error) {
    explain(error, input.action);
  }
}

/**
 * The swap for the trader's wallet to sign, with the minimum output from the quote they accepted.
 * When sponsored, the sponsor is the fee payer and signs first; it only ever signs transactions
 * built here.
 */
export async function buildTrade(input: z.infer<typeof tradeRequest>): Promise<TradeTransaction> {
  try {
    if (!allow(`trade:${input.trader}`, 60, 60 * 60_000)) {
      throw new TradeError(
        "rate",
        "Too many trades from this wallet. Try again in a few minutes.",
        429,
      );
    }
    const { swap } = await resolveSwap(input);
    const trader = new PublicKey(input.trader);
    const sponsor = await sponsorFor(input.trader);
    const payer = sponsor?.publicKey ?? trader;
    const context = getChain();
    const instructions = await swapInstructions(context, {
      ...swap,
      trader,
      payer,
      minOutput: BigInt(input.minOutput),
    });
    const { blockhash, lastValidBlockHeight } =
      await context.connection.getLatestBlockhash("confirmed");
    let transaction = unsignedTransaction(payer, instructions, blockhash);
    if (sponsor) {
      const tx = VersionedTransaction.deserialize(Buffer.from(transaction, "base64"));
      sponsorSign(tx, sponsor);
      transaction = Buffer.from(tx.serialize()).toString("base64");
    }
    return { transaction, sponsored: sponsor !== null, blockhash, lastValidBlockHeight };
  } catch (error) {
    explain(error, input.action);
  }
}
