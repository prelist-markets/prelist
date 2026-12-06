import "server-only";
import {
  marginalYesPrice,
  minimumOutput,
  quoteRange,
  rangeInstructions,
  SWAP_FEE_BPS,
  splitRangeAmount,
  unsignedTransaction,
} from "@prelist/chain";
import { PublicKey, VersionedTransaction } from "@solana/web3.js";
import { z } from "zod";
import {
  isTradable,
  type RangeQuote,
  SLIPPAGE_BPS,
  type TradeTransaction,
  toRawUsdc,
} from "@/lib/ladder";
import { getChain, keeperAuthority } from "./clients";
import { getLadderView, getMarkets } from "./ladders";
import { allow, getSponsor, sponsorFor, sponsorSign } from "./sponsor";
import { explain, MAX_TRADE_USDC, publicKey, RAW, TradeError } from "./trade";

const rawAmount = z.string().regex(/^[1-9]\d{0,18}$/);

export const rangeQuoteRequest = z.object({
  ladderId: z.string().uuid(),
  lowerIndex: z.number().int().min(0).max(31),
  upperIndex: z.number().int().min(0).max(31),
  amount: z.string().max(20),
  trader: publicKey.optional(),
});

export const rangeTradeRequest = rangeQuoteRequest.extend({
  trader: publicKey,
  lowerAmount: rawAmount,
  upperAmount: rawAmount,
  lowerMinOutput: rawAmount,
  upperMinOutput: rawAmount,
});

async function resolveRange(input: z.infer<typeof rangeQuoteRequest>) {
  const ladder = await getLadderView(input.ladderId);
  if (!ladder) throw new TradeError("not_found", "This ladder doesn't exist.", 404);
  if (!isTradable(ladder, Date.now())) {
    throw new TradeError("closed", "Trading on this ladder has closed.", 409);
  }
  const lowerAt = ladder.rungs.findIndex((rung) => rung.index === input.lowerIndex);
  const upperAt = ladder.rungs.findIndex((rung) => rung.index === input.upperIndex);
  const lowerRung = ladder.rungs[lowerAt];
  const upperRung = ladder.rungs[upperAt];
  if (!lowerRung || !upperRung) throw new TradeError("not_found", "This rung doesn't exist.", 404);
  if (lowerRung.strike >= upperRung.strike) {
    throw new TradeError("range", "Pick a lower strike below the upper one.");
  }

  const amount = toRawUsdc(input.amount);
  if (amount === null) throw new TradeError("amount", "Enter an amount in USDC.");
  if (amount < 2n * RAW) throw new TradeError("amount", "The smallest range bet is 2 USDC.");
  if (amount > MAX_TRADE_USDC) throw new TradeError("amount", "The largest trade is 10,000 USDC.");

  const markets = await getMarkets(ladder);
  const lower = markets[lowerAt];
  const upper = markets[upperAt];
  if (!lower || !upper || lower.resolved || upper.resolved) {
    throw new TradeError("closed", "These rungs are no longer trading.", 409);
  }
  const lowerYes = marginalYesPrice(lower);
  const upperYes = marginalYesPrice(upper);
  const leg = (market: typeof lower) => ({
    market: market.address,
    marketAuthority: market.authority,
    yesMint: market.yesMint,
    noMint: market.noMint,
  });
  return { amount, lower: leg(lower), upper: leg(upper), lowerYes, upperYes };
}

/**
 * Exact quote for a range bet, simulating both legs in one transaction. Before a wallet connects
 * it simulates as the keeper; the output depends only on the markets.
 */
export async function quoteRangeTrade(
  input: z.infer<typeof rangeQuoteRequest>,
): Promise<RangeQuote> {
  try {
    const range = await resolveRange(input);
    const split = splitRangeAmount(range.amount, range.lowerYes, 1 - range.upperYes);
    if (split.lower <= 0n || split.upper <= 0n) {
      throw new TradeError("amount", "This amount is too small to split across both rungs.");
    }
    const trader = input.trader ? new PublicKey(input.trader) : keeperAuthority();
    const payer = input.trader ? getSponsor()?.publicKey : undefined;
    const quote = await quoteRange(getChain(), {
      trader,
      ...(payer ? { payer } : {}),
      lower: { ...range.lower, amountIn: split.lower },
      upper: { ...range.upper, amountIn: split.upper },
    });
    if (quote.lowerShares <= 0n || quote.upperShares <= 0n) {
      throw new TradeError("liquidity", "This amount is too small to fill.");
    }
    const fee = (range.amount * BigInt(SWAP_FEE_BPS)) / 10_000n;
    return {
      amountIn: range.amount.toString(),
      lowerAmount: split.lower.toString(),
      upperAmount: split.upper.toString(),
      lowerShares: quote.lowerShares.toString(),
      upperShares: quote.upperShares.toString(),
      lowerMinOutput: minimumOutput({ output: quote.lowerShares }, SLIPPAGE_BPS).toString(),
      upperMinOutput: minimumOutput({ output: quote.upperShares }, SLIPPAGE_BPS).toString(),
      slippageBps: SLIPPAGE_BPS,
      feeUsdc: Number(fee) / 1e6,
      chance: Math.max(0, range.lowerYes - range.upperYes),
      quotedAt: Date.now(),
    };
  } catch (error) {
    if (error instanceof Error && /ComputationalBudgetExceeded|exceeded CUs/i.test(error.message)) {
      throw new TradeError("compute", "This range is too heavy for one transaction right now.");
    }
    explain(error, "buy");
  }
}

/** Both legs for the trader to sign, with the split and minimums from the accepted quote. */
export async function buildRangeTrade(
  input: z.infer<typeof rangeTradeRequest>,
): Promise<TradeTransaction> {
  try {
    if (!allow(`trade:${input.trader}`, 60, 60 * 60_000)) {
      throw new TradeError(
        "rate",
        "Too many trades from this wallet. Try again in a few minutes.",
        429,
      );
    }
    const range = await resolveRange(input);
    const lowerAmount = BigInt(input.lowerAmount);
    const upperAmount = BigInt(input.upperAmount);
    if (lowerAmount + upperAmount !== range.amount) {
      throw new TradeError("amount", "The quote no longer matches the amount. Quote again.");
    }
    const trader = new PublicKey(input.trader);
    const sponsor = await sponsorFor(input.trader);
    const payer = sponsor?.publicKey ?? trader;
    const context = getChain();
    const instructions = await rangeInstructions(context, {
      trader,
      payer,
      lower: { ...range.lower, amountIn: lowerAmount, minOutput: BigInt(input.lowerMinOutput) },
      upper: { ...range.upper, amountIn: upperAmount, minOutput: BigInt(input.upperMinOutput) },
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
    explain(error, "buy");
  }
}
