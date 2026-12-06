import type { Connection, VersionedTransactionResponse } from "@solana/web3.js";

/** Waits before each retry, in ms: about 7 s in all. */
const RETRY_DELAYS_MS = [500, 1_000, 2_000, 3_500];

/**
 * A transaction just confirmed through sendTransaction. An RPC's history index can trail
 * confirmation by a moment and answer null meanwhile, so retry before giving up.
 */
export async function fetchConfirmedTransaction(
  connection: Pick<Connection, "getTransaction">,
  signature: string,
  delaysMs: readonly number[] = RETRY_DELAYS_MS,
): Promise<VersionedTransactionResponse | null> {
  for (let attempt = 0; ; attempt++) {
    const tx = await connection.getTransaction(signature, {
      commitment: "confirmed",
      maxSupportedTransactionVersion: 0,
    });
    const delay = delaysMs[attempt];
    if (tx || delay === undefined) return tx;
    await new Promise((resolve) => setTimeout(resolve, delay));
  }
}
