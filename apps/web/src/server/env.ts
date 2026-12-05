import "server-only";
import { z } from "zod";

const schema = z.object({
  DATABASE_URL: z.string().min(1),
  SOLANA_RPC_URL: z.url().default("https://api.devnet.solana.com"),
  /** Devnet RPC that keeps transaction history; some providers' devnet nodes don't serve it. */
  SOLANA_HISTORY_RPC_URL: z.url().default("https://api.devnet.solana.com"),
  /** Only markets created by this key are shown, so nobody can slip a market into a ladder. */
  PRELIST_KEEPER_PUBKEY: z.string().default("9xSUHNMwVbe84oDketHX3vNDfS8htQvyk4pdbJECWBqa"),
  /** The keeper's base URL, for the admin page's health view and ladder creation. Optional. */
  KEEPER_URL: z.url().optional(),
  /** Devnet fee sponsor: a keypair file path, or the JSON array itself on hosts. Optional. */
  PRELIST_SPONSOR_KEYPAIR: z.string().optional(),
});

let parsed: z.infer<typeof schema> | null = null;

/** Read on first use, not at import, so builds don't need runtime secrets. */
export function env() {
  if (!parsed) {
    const set = Object.fromEntries(Object.entries(process.env).filter(([, v]) => v !== ""));
    parsed = schema.parse(set);
  }
  return parsed;
}
