import {
  type PublicKey,
  type TransactionInstruction,
  TransactionMessage,
  VersionedTransaction,
} from "@solana/web3.js";

/**
 * An unsigned v0 transaction for a wallet to sign, as base64. The server builds it so the
 * browser never loads the pm-AMM SDK; the wallet only signs and sends.
 */
export function unsignedTransaction(
  payer: PublicKey,
  instructions: TransactionInstruction[],
  recentBlockhash: string,
): string {
  const message = new TransactionMessage({
    payerKey: payer,
    recentBlockhash,
    instructions,
  }).compileToV0Message();
  return Buffer.from(new VersionedTransaction(message).serialize()).toString("base64");
}
