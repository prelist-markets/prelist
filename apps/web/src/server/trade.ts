import "server-only";
import {
  ChainError,
  minimumOutput,
  quoteSwap,
  SWAP_FEE_BPS,
  swapInstructions,
  unsignedTransaction,
} from "@prelist/chain";
import { PublicKey } from "@solana/web3.js";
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

const MAX_TRADE_USDC = 10_000n * 1_000_000n;

const publicKey = z.string().refine((value) => {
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

  const amountIn = toRawUsdc(input.amount);
  if (amountIn === null) throw new TradeError("amount", "Enter an amount in USDC.");
  if (amountIn < 1_000_000n) throw new TradeError("amount", "The smallest trade is 1 USDC.");
  if (amountIn > MAX_TRADE_USDC)
    throw new TradeError("amount", "The largest trade is 10,000 USDC.");

  const market = (await getMarkets(ladder))[position];
  if (!market || market.resolved) {
    throw new TradeError("closed", "This rung is no longer trading.", 409);
  }
  return {
    ladder,
    swap: {
      market: market.address,
      marketAuthority: market.authority,
      yesMint: market.yesMint,
      noMint: market.noMint,
      direction: input.side === "yes" ? "usdcToYes" : "usdcToNo",
      amountIn,
    },
  };
}

function explain(error: unknown): never {
  if (error instanceof TradeError) throw error;
  if (error instanceof ChainError) {
    if (error.is("insufficientBalance") || error.logs.some((l) => /insufficient funds/i.test(l))) {
      throw new TradeError("balance", "Not enough test USDC in this wallet.");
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
    const quote = await quoteSwap(getChain(), { ...swap, trader });
    if (quote.output <= 0n) throw new TradeError("liquidity", "This amount is too small to fill.");
    const fee = (swap.amountIn * BigInt(SWAP_FEE_BPS)) / 10_000n;
    return {
      amountIn: swap.amountIn.toString(),
      output: quote.output.toString(),
      minOutput: minimumOutput(quote, SLIPPAGE_BPS).toString(),
      slippageBps: SLIPPAGE_BPS,
      feeUsdc: Number(fee) / 1e6,
      averagePrice: Number(swap.amountIn - fee) / Number(quote.output),
      quotedAt: Date.now(),
    };
  } catch (error) {
    explain(error);
  }
}

/** Unsigned swap for the trader's wallet, with the minimum output from the quote they accepted. */
export async function buildTrade(input: z.infer<typeof tradeRequest>): Promise<TradeTransaction> {
  try {
    const { swap } = await resolveSwap(input);
    const trader = new PublicKey(input.trader);
    const context = getChain();
    const instructions = await swapInstructions(context, {
      ...swap,
      trader,
      minOutput: BigInt(input.minOutput),
    });
    const { blockhash, lastValidBlockHeight } =
      await context.connection.getLatestBlockhash("confirmed");
    return {
      transaction: unsignedTransaction(trader, instructions, blockhash),
      blockhash,
      lastValidBlockHeight,
    };
  } catch (error) {
    explain(error);
  }
}
