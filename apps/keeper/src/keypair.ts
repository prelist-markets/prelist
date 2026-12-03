import { readFileSync } from "node:fs";
import { Keypair } from "@solana/web3.js";

/** Loads the keeper keypair from a JSON file path or from the JSON array itself. */
export function loadKeypair(value: string): Keypair {
  const json = value.trim().startsWith("[") ? value : readFileSync(value, "utf8");
  const bytes = JSON.parse(json) as unknown;
  if (!Array.isArray(bytes) || bytes.length !== 64) {
    throw new Error("keeper keypair must be a 64-byte JSON array");
  }
  return Keypair.fromSecretKey(Uint8Array.from(bytes as number[]));
}
