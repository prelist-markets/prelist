import { AccountLayout, getAssociatedTokenAddressSync } from "@solana/spl-token";
import { type PublicKey, TransactionMessage, VersionedTransaction } from "@solana/web3.js";
import type { ChainContext } from "./client";
import { type SwapInput, swapInstructions } from "./instructions";
import { toChainError } from "./send";

export interface SwapQuote {
  /** Exact raw output the trader would receive, after fees. */
  output: bigint;
}

/**
 * Swap quote from simulating the swap on-chain and reading the change in the
 * trader's output token account. It is exact at the simulated slot; pm-AMM
 * liquidity decays every second, so execution moments later fills slightly
 * differently. Re-quote often and always send a minimum output.
 */
export async function quoteSwap(
  context: ChainContext,
  input: Omit<SwapInput, "minOutput">,
): Promise<SwapQuote> {
  const outputMint = outputMintOf(input, context.network.collateralMint);
  const outputAccount = getAssociatedTokenAddressSync(outputMint, input.trader);
  const before = await tokenBalance(context, outputAccount);

  const instructions = await swapInstructions(context, { ...input, minOutput: 0n });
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
      accounts: { encoding: "base64", addresses: [outputAccount.toBase58()] },
    },
  );
  if (simulation.value.err) {
    throw toChainError({
      message: `simulation failed: ${JSON.stringify(simulation.value.err)}`,
      logs: simulation.value.logs ?? [],
    });
  }

  const data = simulation.value.accounts?.[0]?.data?.[0];
  if (!data) throw new Error("simulation returned no output account");
  const after = AccountLayout.decode(Buffer.from(data, "base64")).amount;
  return { output: after - before };
}

/** Minimum output for a slippage tolerance in basis points. */
export function minimumOutput(quote: SwapQuote, slippageBps: number): bigint {
  if (!Number.isInteger(slippageBps) || slippageBps < 0 || slippageBps > 10_000) {
    throw new RangeError("slippage must be an integer number of basis points in [0, 10000]");
  }
  return (quote.output * BigInt(10_000 - slippageBps)) / 10_000n;
}

function outputMintOf(input: Omit<SwapInput, "minOutput">, collateral: PublicKey): PublicKey {
  switch (input.direction) {
    case "usdcToYes":
    case "noToYes":
      return input.yesMint;
    case "usdcToNo":
    case "yesToNo":
      return input.noMint;
    case "yesToUsdc":
    case "noToUsdc":
      return collateral;
  }
}

async function tokenBalance(context: ChainContext, account: PublicKey): Promise<bigint> {
  const info = await context.connection.getAccountInfo(account, "confirmed");
  return info ? AccountLayout.decode(info.data).amount : 0n;
}
