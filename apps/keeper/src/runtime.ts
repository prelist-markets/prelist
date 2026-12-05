import { DataClient } from "@prelist/data";
import { connect } from "@prelist/db";
import { Connection } from "@solana/web3.js";
import { createChainAdapter } from "./adapters/chain";
import { createDataAdapter } from "./adapters/data";
import { createPythAdapter } from "./adapters/pyth";
import type { Config } from "./config";
import { loadKeypair } from "./keypair";
import type { Deps, Logger } from "./ports";

/** One JSON line per event; hosts index these without extra setup. */
export const jsonLogger: Logger = {
  info: (message, fields) => write("info", message, fields),
  warn: (message, fields) => write("warn", message, fields),
  error: (message, fields) => write("error", message, fields),
};

function write(level: string, message: string, fields?: Record<string, unknown>) {
  const line = JSON.stringify(
    { time: new Date().toISOString(), level, message, ...fields },
    (_k, v) => (typeof v === "bigint" ? v.toString() : v),
  );
  (level === "error" ? console.error : console.log)(line);
}

/** Production dependencies: devnet markets, CoinGecko data, mainnet Pyth, Neon. */
export function createDeps(config: Config, log: Logger = jsonLogger): Deps {
  const keypair = loadKeypair(config.PRELIST_KEEPER_KEYPAIR);
  return {
    db: connect(config.DATABASE_URL),
    chain: createChainAdapter(
      new Connection(config.SOLANA_RPC_URL, "confirmed"),
      keypair,
      new Connection(config.SOLANA_HISTORY_RPC_URL, "confirmed"),
    ),
    data: createDataAdapter(new DataClient()),
    pyth: createPythAdapter(new Connection(config.MAINNET_RPC_URL, "confirmed")),
    log,
    now: () => Math.floor(Date.now() / 1000),
  };
}
