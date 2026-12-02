import { CU, PROTOCOL_DAO, randomU48, type SwapDirection } from "@pm-amm/sdk";
import {
  createAssociatedTokenAccountIdempotentInstruction,
  getAssociatedTokenAddressSync,
} from "@solana/spl-token";
import { ComputeBudgetProgram, type PublicKey, type TransactionInstruction } from "@solana/web3.js";
import type { ChainContext } from "./client";

export interface CreateRungInput {
  authority: PublicKey;
  /** Absolute close, unix seconds. Every rung of a ladder shares it. */
  endTs: number;
  /** Shown in wallets; at most 64 bytes. */
  name: string;
  initialPriceBps: number;
  /** First liquidity deposit in collateral base units. */
  liquidity: bigint;
  /** Optional priority fee in micro-lamports per compute unit. */
  priorityFee?: number;
}

export interface CreateRungResult {
  marketId: number;
  market: PublicKey;
  instructions: TransactionInstruction[];
}

/** Creates a rung market with an absolute end time and seeds its liquidity in one transaction. */
export async function createRungInstructions(
  context: ChainContext,
  input: CreateRungInput,
): Promise<CreateRungResult> {
  if (new TextEncoder().encode(input.name).length > 64) {
    throw new RangeError("rung name exceeds 64 bytes");
  }
  if (input.liquidity <= 0n) throw new RangeError("liquidity must be positive");

  const { pmAmm, network } = context;
  const marketId = randomU48();
  const market = pmAmm.marketPda(marketId);
  const collateralAccount = getAssociatedTokenAddressSync(network.collateralMint, input.authority);

  const instructions = [
    ...computeBudget(CU.HEAVY, input.priorityFee),
    createAssociatedTokenAccountIdempotentInstruction(
      input.authority,
      collateralAccount,
      input.authority,
      network.collateralMint,
    ),
    await pmAmm.ix.initializeMarket({
      authority: input.authority,
      marketId,
      endTs: input.endTs,
      name: input.name,
      initialPriceBps: input.initialPriceBps,
    }),
    await pmAmm.ix.depositLiquidity({
      signer: input.authority,
      market,
      amount: input.liquidity,
    }),
  ];
  return { marketId, market, instructions };
}

/** Resolves a rung. Only the market authority can sign, and only after the close. */
export async function resolveRungInstructions(
  context: ChainContext,
  input: { authority: PublicKey; market: PublicKey; outcome: "YES" | "NO"; priorityFee?: number },
): Promise<TransactionInstruction[]> {
  return [
    ...computeBudget(CU.DEFAULT, input.priorityFee),
    await context.pmAmm.ix.resolveMarket({
      signer: input.authority,
      market: input.market,
      side: input.outcome === "YES" ? "yes" : "no",
    }),
  ];
}

export interface SwapInput {
  trader: PublicKey;
  market: PublicKey;
  /** The market's authority, which receives half the fee. */
  marketAuthority: PublicKey;
  yesMint: PublicKey;
  noMint: PublicKey;
  direction: SwapDirection;
  /** Raw base units of the input token. */
  amountIn: bigint;
  /** Minimum raw output after fees; the swap fails below it. */
  minOutput: bigint;
  priorityFee?: number;
}

/**
 * A trader's swap, with idempotent creation of every token account the program
 * touches: the trader's collateral, YES and NO accounts, and both fee accounts.
 */
export async function swapInstructions(
  context: ChainContext,
  input: SwapInput,
): Promise<TransactionInstruction[]> {
  if (input.amountIn <= 0n) throw new RangeError("amount must be positive");
  if (input.minOutput < 0n) throw new RangeError("minimum output must be non-negative");
  const mint = context.network.collateralMint;

  const accounts = [
    ensureTokenAccount(input.trader, input.trader, mint),
    ensureTokenAccount(input.trader, input.trader, input.yesMint),
    ensureTokenAccount(input.trader, input.trader, input.noMint),
    ensureTokenAccount(input.trader, PROTOCOL_DAO, mint, true),
  ];
  if (!input.marketAuthority.equals(input.trader)) {
    accounts.push(ensureTokenAccount(input.trader, input.marketAuthority, mint, true));
  }

  return [
    ...computeBudget(CU.HEAVY, input.priorityFee),
    ...accounts,
    await context.pmAmm.ix.swap({
      signer: input.trader,
      market: input.market,
      direction: input.direction,
      amountIn: input.amountIn,
      minOutput: input.minOutput,
      creatorAuthority: input.marketAuthority,
    }),
  ];
}

/** Claims 1 collateral unit per winning token after resolution. */
export async function claimInstructions(
  context: ChainContext,
  input: {
    trader: PublicKey;
    market: PublicKey;
    yesMint: PublicKey;
    noMint: PublicKey;
    priorityFee?: number;
  },
): Promise<TransactionInstruction[]> {
  const mint = context.network.collateralMint;
  return [
    ...computeBudget(CU.HEAVY, input.priorityFee),
    ensureTokenAccount(input.trader, input.trader, input.yesMint),
    ensureTokenAccount(input.trader, input.trader, input.noMint),
    ensureTokenAccount(input.trader, input.trader, mint),
    await context.pmAmm.ix.claimWinnings({ signer: input.trader, market: input.market }),
  ];
}

function ensureTokenAccount(
  payer: PublicKey,
  owner: PublicKey,
  mint: PublicKey,
  allowOwnerOffCurve = false,
): TransactionInstruction {
  const account = getAssociatedTokenAddressSync(mint, owner, allowOwnerOffCurve);
  return createAssociatedTokenAccountIdempotentInstruction(payer, account, owner, mint);
}

function computeBudget(units: number, priorityFee?: number): TransactionInstruction[] {
  const instructions = [ComputeBudgetProgram.setComputeUnitLimit({ units })];
  if (priorityFee && priorityFee > 0) {
    instructions.push(ComputeBudgetProgram.setComputeUnitPrice({ microLamports: priorityFee }));
  }
  return instructions;
}
