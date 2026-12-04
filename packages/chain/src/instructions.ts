import { createHash } from "node:crypto";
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
  /**
   * Market id (u48). Pass `rungMarketId` so a retry after a crash targets the
   * same market instead of creating a duplicate; random when omitted.
   */
  marketId?: number;
}

/**
 * Deterministic market id for a ladder's rung: the first 6 bytes of
 * SHA-256("prelist:<ladderId>:<index>"). Collisions with other markets are
 * about 1 in 2^48.
 */
export function rungMarketId(ladderId: string, index: number): number {
  const digest = createHash("sha256").update(`prelist:${ladderId}:${index}`).digest();
  return digest.readUIntBE(0, 6);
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
  const marketId = input.marketId ?? randomU48();
  if (!Number.isSafeInteger(marketId) || marketId < 0 || marketId >= 2 ** 48) {
    throw new RangeError(`market id ${marketId} is not a u48`);
  }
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
  /**
   * Pays the fee and the rent for any token account the swap creates. Defaults to the trader;
   * the web app passes a sponsor so new wallets can trade without holding SOL.
   */
  payer?: PublicKey;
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
  const payer = input.payer ?? input.trader;

  const accounts = [
    ensureTokenAccount(payer, input.trader, mint),
    ensureTokenAccount(payer, input.trader, input.yesMint),
    ensureTokenAccount(payer, input.trader, input.noMint),
    ensureTokenAccount(payer, PROTOCOL_DAO, mint, true),
  ];
  if (!input.marketAuthority.equals(input.trader)) {
    accounts.push(ensureTokenAccount(payer, input.marketAuthority, mint, true));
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
    /** Pays the fee and any account rent; defaults to the trader. */
    payer?: PublicKey;
    market: PublicKey;
    yesMint: PublicKey;
    noMint: PublicKey;
    priorityFee?: number;
  },
): Promise<TransactionInstruction[]> {
  const mint = context.network.collateralMint;
  const payer = input.payer ?? input.trader;
  return [
    ...computeBudget(CU.HEAVY, input.priorityFee),
    ensureTokenAccount(payer, input.trader, input.yesMint),
    ensureTokenAccount(payer, input.trader, input.noMint),
    ensureTokenAccount(payer, input.trader, mint),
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
