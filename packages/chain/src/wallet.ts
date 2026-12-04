import {
  createAssociatedTokenAccountIdempotentInstruction,
  getAssociatedTokenAddressSync,
  TOKEN_PROGRAM_ID,
} from "@solana/spl-token";
import {
  ComputeBudgetProgram,
  type PublicKey,
  type TokenBalance,
  type TransactionInstruction,
  TransactionMessage,
  VersionedTransaction,
} from "@solana/web3.js";
import type { ChainContext } from "./client";

/** Solana's packet limit for one serialized transaction. */
export const MAX_TRANSACTION_BYTES = 1_232;

/** Measured claim cost is well under this; the margin covers the idempotent account checks. */
const CLAIM_COMPUTE_UNITS = 120_000;

export interface RungMints {
  yes: PublicKey;
  no: PublicKey;
}

/** A rung market's YES and NO mints, derived without an RPC call. */
export function rungMints(context: ChainContext, market: PublicKey): RungMints {
  return { yes: context.pmAmm.yesMint(market), no: context.pmAmm.noMint(market) };
}

/** Raw balances of every SPL token the wallet holds, by mint, in one RPC call. Empty accounts are left out. */
export async function tokenBalances(
  context: ChainContext,
  owner: PublicKey,
): Promise<Map<string, bigint>> {
  const { value } = await context.connection.getParsedTokenAccountsByOwner(
    owner,
    { programId: TOKEN_PROGRAM_ID },
    "confirmed",
  );
  const balances = new Map<string, bigint>();
  for (const { account } of value) {
    const info = (account.data as { parsed?: { info?: ParsedTokenInfo } }).parsed?.info;
    if (!info) continue;
    const amount = BigInt(info.tokenAmount.amount);
    if (amount > 0n) balances.set(info.mint, (balances.get(info.mint) ?? 0n) + amount);
  }
  return balances;
}

interface ParsedTokenInfo {
  mint: string;
  tokenAmount: { amount: string };
}

/**
 * How a transaction changed one owner's token balances, by mint, in raw units. Read from the
 * confirmed transaction's own balance records, so it reflects exactly what executed.
 */
export function tokenChanges(
  meta: {
    preTokenBalances?: TokenBalance[] | null;
    postTokenBalances?: TokenBalance[] | null;
  },
  owner: string,
): Map<string, bigint> {
  const changes = new Map<string, bigint>();
  const add = (balances: TokenBalance[] | null | undefined, sign: 1n | -1n) => {
    for (const balance of balances ?? []) {
      if (balance.owner !== owner) continue;
      const amount = BigInt(balance.uiTokenAmount.amount) * sign;
      changes.set(balance.mint, (changes.get(balance.mint) ?? 0n) + amount);
    }
  };
  add(meta.postTokenBalances, 1n);
  add(meta.preTokenBalances, -1n);
  for (const [mint, change] of changes) if (change === 0n) changes.delete(mint);
  return changes;
}

/**
 * Claims winnings on several rungs. Each claim burns both sides and pays 1 test USDC per winning
 * share. Claims are packed into as few transactions as fit the size limit; each one also makes
 * sure the token accounts the program needs exist, in case a wallet only ever held one side.
 */
export async function claimTransactions(
  context: ChainContext,
  input: {
    trader: PublicKey;
    /** Pays fees and any account rent; the web app passes a sponsor. */
    payer: PublicKey;
    markets: PublicKey[];
    recentBlockhash: string;
  },
): Promise<string[]> {
  const { trader, payer } = input;
  const mint = context.network.collateralMint;
  const groups: TransactionInstruction[][] = [];
  for (const market of input.markets) {
    const mints = rungMints(context, market);
    groups.push([
      ensureAccount(payer, trader, mints.yes),
      ensureAccount(payer, trader, mints.no),
      await context.pmAmm.ix.claimWinnings({ signer: trader, market }),
    ]);
  }
  const shared = [ensureAccount(payer, trader, mint)];
  return packTransactions(payer, shared, groups, input.recentBlockhash);
}

/**
 * Greedily fills transactions with whole instruction groups, keeping each under the size limit.
 * Every transaction starts with a compute limit sized to its groups and the shared instructions.
 */
export function packTransactions(
  payer: PublicKey,
  shared: TransactionInstruction[],
  groups: TransactionInstruction[][],
  recentBlockhash: string,
): string[] {
  const build = (batch: TransactionInstruction[][]) =>
    new VersionedTransaction(
      new TransactionMessage({
        payerKey: payer,
        recentBlockhash,
        instructions: [
          ComputeBudgetProgram.setComputeUnitLimit({
            units: Math.min(1_400_000, 20_000 + batch.length * CLAIM_COMPUTE_UNITS),
          }),
          ...shared,
          ...batch.flat(),
        ],
      }).compileToV0Message(),
    );
  // A new VersionedTransaction holds zeroed signature slots, so this is the signed size.
  const size = (tx: VersionedTransaction) => {
    try {
      return tx.serialize().length;
    } catch {
      return Number.POSITIVE_INFINITY;
    }
  };

  const transactions: VersionedTransaction[] = [];
  let batch: TransactionInstruction[][] = [];
  for (const group of groups) {
    const candidate = [...batch, group];
    if (size(build(candidate)) <= MAX_TRANSACTION_BYTES) {
      batch = candidate;
      continue;
    }
    if (batch.length === 0) throw new RangeError("one claim does not fit in a transaction");
    transactions.push(build(batch));
    batch = [group];
  }
  if (batch.length > 0) transactions.push(build(batch));
  return transactions.map((tx) => Buffer.from(tx.serialize()).toString("base64"));
}

function ensureAccount(
  payer: PublicKey,
  owner: PublicKey,
  mint: PublicKey,
): TransactionInstruction {
  const account = getAssociatedTokenAddressSync(mint, owner);
  return createAssociatedTokenAccountIdempotentInstruction(payer, account, owner, mint);
}
