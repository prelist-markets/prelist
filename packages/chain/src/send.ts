import { mapAnchorError, type PmAmmError } from "@pm-amm/sdk";
import {
  type Connection,
  type Keypair,
  type TransactionInstruction,
  TransactionMessage,
  VersionedTransaction,
} from "@solana/web3.js";

export class ChainError extends Error {
  constructor(
    message: string,
    /** The pm-AMM program error, when the failure came from the program. */
    readonly program: PmAmmError | null,
    readonly logs: readonly string[] = [],
  ) {
    super(message);
    this.name = "ChainError";
  }

  is(name: string): boolean {
    return this.program?.name === name;
  }
}

/** Signs with the given keypairs, sends, and waits for confirmation. */
export async function sendInstructions(
  connection: Connection,
  instructions: TransactionInstruction[],
  payer: Keypair,
  extraSigners: Keypair[] = [],
): Promise<string> {
  const { blockhash, lastValidBlockHeight } = await connection.getLatestBlockhash("confirmed");
  const message = new TransactionMessage({
    payerKey: payer.publicKey,
    recentBlockhash: blockhash,
    instructions,
  }).compileToV0Message();
  const transaction = new VersionedTransaction(message);
  transaction.sign([payer, ...extraSigners]);

  try {
    const signature = await connection.sendTransaction(transaction, { maxRetries: 3 });
    const result = await connection.confirmTransaction(
      { signature, blockhash, lastValidBlockHeight },
      "confirmed",
    );
    if (result.value.err) {
      throw new ChainError(
        `transaction ${signature} failed: ${JSON.stringify(result.value.err)}`,
        null,
      );
    }
    return signature;
  } catch (error) {
    throw toChainError(error);
  }
}

export function toChainError(error: unknown): ChainError {
  if (error instanceof ChainError) return error;
  const program = mapAnchorError(error);
  const logs = (error as { logs?: string[] } | null)?.logs ?? [];
  const message = program
    ? `pm-AMM ${program.name}${program.msg ? `: ${program.msg}` : ""}`
    : error instanceof Error
      ? error.message
      : String(error);
  return new ChainError(message, program, logs);
}
