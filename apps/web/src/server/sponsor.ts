import "server-only";
import { readFileSync } from "node:fs";
import { Keypair, LAMPORTS_PER_SOL, type VersionedTransaction } from "@solana/web3.js";
import { memo } from "./cache";
import { getChain } from "./clients";
import { env } from "./env";

let sponsor: Keypair | null | undefined;

/**
 * Devnet-only key that pays fees and token-account rent, so a new wallet can trade with test
 * USDC alone (the faucet gives no SOL). Separate from the keeper key, which the web never holds.
 */
export function getSponsor(): Keypair | null {
  if (sponsor !== undefined) return sponsor;
  const value = env().PRELIST_SPONSOR_KEYPAIR;
  if (!value) {
    sponsor = null;
    return sponsor;
  }
  const json = value.trim().startsWith("[") ? value : readFileSync(value, "utf8");
  sponsor = Keypair.fromSecretKey(Uint8Array.from(JSON.parse(json) as number[]));
  return sponsor;
}

/** Below this the sponsor stops paying and traders pay their own fees. */
const MIN_SPONSOR_LAMPORTS = 0.05 * LAMPORTS_PER_SOL;

const sponsorBalance = memo(
  30_000,
  (key: string) => key,
  async () => {
    const key = getSponsor();
    return key ? getChain().connection.getBalance(key.publicKey, "confirmed") : 0;
  },
);

/** The sponsor, when it can still pay and this trader is within the sponsorship limit. */
export async function sponsorFor(trader: string): Promise<Keypair | null> {
  const key = getSponsor();
  if (!key) return null;
  if ((await sponsorBalance(key.publicKey.toBase58())) < MIN_SPONSOR_LAMPORTS) return null;
  return allow(`sponsor:${trader}`, 30, 60 * 60_000) ? key : null;
}

export function sponsorSign(transaction: VersionedTransaction, key: Keypair): void {
  // Partial: the trader's wallet adds its own signature afterwards.
  transaction.sign([key]);
}

const windows = new Map<string, number[]>();

/** Sliding-window limit per key, per server instance. Enough for devnet abuse control. */
export function allow(key: string, limit: number, windowMs: number): boolean {
  const now = Date.now();
  const recent = (windows.get(key) ?? []).filter((t) => now - t < windowMs);
  if (recent.length >= limit) {
    windows.set(key, recent);
    return false;
  }
  recent.push(now);
  windows.set(key, recent);
  if (windows.size > 5_000) {
    for (const [k, times] of windows)
      if (times.every((t) => now - t >= windowMs)) windows.delete(k);
  }
  return true;
}
