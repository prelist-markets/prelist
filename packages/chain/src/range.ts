import { AccountLayout, getAssociatedTokenAddressSync } from "@solana/spl-token";
import {
  ComputeBudgetProgram,
  type PublicKey,
  type TransactionInstruction,
  TransactionMessage,
  VersionedTransaction,
} from "@solana/web3.js";
import type { ChainContext } from "./client";
import { type SwapInput, swapInstructions } from "./instructions";
import { toChainError } from "./send";

/** The most compute a transaction may request. Two swaps measured about 1.23M together. */
const MAX_COMPUTE_UNITS = 1_400_000;

type Leg = Pick<SwapInput, "market" | "marketAuthority" | "yesMint" | "noMint" | "amountIn"> & {
  /** Minimum raw shares out; 0 when quoting. */
  minOutput: bigint;
};

export interface RangeInput {
  trader: PublicKey;
  /** Pays the fee and account rent; defaults to the trader. */
  payer?: PublicKey;
  /** YES on the lower strike: pays when the value settles above it. */
  lower: Leg;
  /** NO on the upper strike: pays when the value settles at or below it. */
  upper: Leg;
}

/**
 * Both legs of a range bet in one transaction, so it fills completely or not at all. Shared
 * account creations appear once and one compute limit covers both swaps.
 */
export async function rangeInstructions(
  context: ChainContext,
  input: RangeInput,
): Promise<TransactionInstruction[]> {
  if (input.lower.market.equals(input.upper.market)) {
    throw new RangeError("a range needs two different rungs");
  }
  const base = { trader: input.trader, ...(input.payer ? { payer: input.payer } : {}) };
  const legs = await Promise.all([
    swapInstructions(context, { ...base, ...input.lower, direction: "usdcToYes" }),
    swapInstructions(context, { ...base, ...input.upper, direction: "usdcToNo" }),
  ]);
  const seen = new Set<string>();
  const merged = [ComputeBudgetProgram.setComputeUnitLimit({ units: MAX_COMPUTE_UNITS })];
  for (const ix of legs.flat()) {
    if (ix.programId.equals(ComputeBudgetProgram.programId)) continue;
    // Identical instructions are the idempotent account creations both legs share.
    const key = `${ix.programId.toBase58()}:${ix.keys.map((k) => k.pubkey.toBase58()).join(",")}:${Buffer.from(ix.data).toString("hex")}`;
    if (seen.has(key)) continue;
    seen.add(key);
    merged.push(ix);
  }
  return merged;
}

export interface RangeQuote {
  /** Exact raw YES shares on the lower rung at the simulated slot. */
  lowerShares: bigint;
  /** Exact raw NO shares on the upper rung. */
  upperShares: bigint;
  unitsConsumed: number | null;
}

/** Exact range quote from simulating both legs together, as the trade will run. */
export async function quoteRange(
  context: ChainContext,
  input: Omit<RangeInput, "lower" | "upper"> & {
    lower: Omit<Leg, "minOutput">;
    upper: Omit<Leg, "minOutput">;
  },
): Promise<RangeQuote> {
  const accounts = [
    getAssociatedTokenAddressSync(input.lower.yesMint, input.trader),
    getAssociatedTokenAddressSync(input.upper.noMint, input.trader),
  ];
  const before = await context.connection.getMultipleAccountsInfo(accounts, "confirmed");
  const instructions = await rangeInstructions(context, {
    ...input,
    lower: { ...input.lower, minOutput: 0n },
    upper: { ...input.upper, minOutput: 0n },
  });
  const { blockhash } = await context.connection.getLatestBlockhash("confirmed");
  const message = new TransactionMessage({
    payerKey: input.payer ?? input.trader,
    recentBlockhash: blockhash,
    instructions,
  }).compileToV0Message();
  const simulation = await context.connection.simulateTransaction(
    new VersionedTransaction(message),
    {
      sigVerify: false,
      replaceRecentBlockhash: true,
      commitment: "confirmed",
      accounts: { encoding: "base64", addresses: accounts.map((a) => a.toBase58()) },
    },
  );
  if (simulation.value.err) {
    throw toChainError({
      message: `simulation failed: ${JSON.stringify(simulation.value.err)}`,
      logs: simulation.value.logs ?? [],
    });
  }
  const balance = (data: Buffer | null | undefined) =>
    data ? AccountLayout.decode(data).amount : 0n;
  const after = simulation.value.accounts ?? [];
  const delta = (i: number) => {
    const raw = after[i]?.data?.[0];
    if (!raw) throw new Error("simulation returned no output account");
    return balance(Buffer.from(raw, "base64")) - balance(before[i]?.data);
  };
  return {
    lowerShares: delta(0),
    upperShares: delta(1),
    unitsConsumed: simulation.value.unitsConsumed ?? null,
  };
}

/**
 * How a USDC amount splits across the legs so both buy about the same number of shares: in
 * proportion to each leg's price. Shares then pay the same outside the range and double inside.
 */
export function splitRangeAmount(
  amount: bigint,
  lowerYesPrice: number,
  upperNoPrice: number,
): { lower: bigint; upper: bigint } {
  if (amount <= 0n) throw new RangeError("amount must be positive");
  if (!(lowerYesPrice > 0 && upperNoPrice > 0)) throw new RangeError("prices must be positive");
  const share = lowerYesPrice / (lowerYesPrice + upperNoPrice);
  // Parts per million keep the split in integer arithmetic.
  const lower = (amount * BigInt(Math.round(share * 1_000_000))) / 1_000_000n;
  return { lower, upper: amount - lower };
}
