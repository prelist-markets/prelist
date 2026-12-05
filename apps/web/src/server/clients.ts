import "server-only";
import { type ChainContext, createChainContext, DEVNET } from "@prelist/chain";
import { DataClient } from "@prelist/data";
import { connect, type Db } from "@prelist/db";
import { Connection, PublicKey } from "@solana/web3.js";
import { env } from "./env";

let db: Db | null = null;
let chain: ChainContext | null = null;
let history: Connection | null = null;
let data: DataClient | null = null;

export function getDb(): Db {
  db ??= connect(env().DATABASE_URL);
  return db;
}

export function getChain(): ChainContext {
  chain ??= createChainContext(new Connection(env().SOLANA_RPC_URL, "confirmed"), DEVNET);
  return chain;
}

/** For reading confirmed transactions; the main RPC may not keep history. */
export function getHistoryConnection(): Connection {
  history ??= new Connection(env().SOLANA_HISTORY_RPC_URL, "confirmed");
  return history;
}

export function keeperAuthority(): PublicKey {
  return new PublicKey(env().PRELIST_KEEPER_PUBKEY);
}

/** CoinGecko stays on the server; its key never reaches the browser. */
export function getData(): DataClient {
  data ??= new DataClient({ maxRetries: 1, timeoutMs: 8_000 });
  return data;
}
