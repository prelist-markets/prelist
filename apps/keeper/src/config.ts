import { z } from "zod";

const schema = z.object({
  DATABASE_URL: z.string().min(1),
  /** Path to the keeper keypair JSON, or the JSON array itself (for hosts with secret stores). */
  PRELIST_KEEPER_KEYPAIR: z.string().min(1),
  /** Devnet RPC where the pm-AMM markets live. */
  SOLANA_RPC_URL: z.url().default("https://api.devnet.solana.com"),
  /** Devnet RPC that keeps transaction history; some providers' devnet nodes don't serve it. */
  SOLANA_HISTORY_RPC_URL: z.url().default("https://api.devnet.solana.com"),
  /** Mainnet RPC for reading Pyth's on-chain prices (OrbitFlare or Helius in production). */
  MAINNET_RPC_URL: z.url().default("https://api.mainnet-beta.solana.com"),
  PORT: z.coerce.number().int().positive().default(8787),
  /** Bearer token for admin endpoints; admin routes are disabled when unset. */
  ADMIN_TOKEN: z.string().min(24).optional(),
  /** Create daily price ladders automatically for AUTO_LADDER_ASSETS. */
  AUTO_CREATE: z
    .enum(["true", "false"])
    .default("false")
    .transform((v) => v === "true"),
  /** Comma-separated SYMBOL:MINT:PYTH_FEED_ID entries; the feed id may be empty. */
  AUTO_LADDER_ASSETS: z
    .string()
    .default(
      "SOL:So11111111111111111111111111111111111111112:ef0d8b6fda2ceba41da15d4095d1da392a0d2f8ed0c6c7bc0f4cfac8c280b56d",
    ),
  /** Test USDC per ladder, whole units. */
  LADDER_BUDGET_USDC: z.coerce.number().positive().default(120),
});

export interface AssetConfig {
  symbol: string;
  mint: string;
  pythFeedId: string | null;
}

export type Config = Omit<z.infer<typeof schema>, "AUTO_LADDER_ASSETS"> & {
  assets: AssetConfig[];
};

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  // An empty line copied from .env.example means "use the default", not "".
  const set = Object.fromEntries(Object.entries(env).filter(([, v]) => v !== ""));
  const parsed = schema.parse(set);
  const { AUTO_LADDER_ASSETS, ...rest } = parsed;
  const assets = AUTO_LADDER_ASSETS.split(",")
    .map((entry) => entry.trim())
    .filter(Boolean)
    .map((entry) => {
      const [symbol, mint, feed] = entry.split(":");
      if (!symbol || !mint) throw new Error(`bad AUTO_LADDER_ASSETS entry "${entry}"`);
      return { symbol, mint, pythFeedId: feed ? feed : null };
    });
  return { ...rest, assets };
}
