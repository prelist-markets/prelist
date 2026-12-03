import type { PythPrice } from "@prelist/chain";
import type { PoolSnapshot, SettlementData, SettlementRequest } from "@prelist/data";
import type { Db } from "@prelist/db";

/**
 * What the jobs need from the outside world. Production wires these to devnet,
 * CoinGecko and Solana mainnet; tests use fakes, so every job runs end to end
 * against a real Postgres without a network.
 */

export interface ChainPort {
  /** Base58 address that creates and resolves every rung. */
  authority: string;
  /**
   * Creates a rung and seeds its liquidity. Idempotent: a retry for the same
   * ladder and index returns the market created earlier instead of a new one.
   */
  createRung(input: {
    ladderId: string;
    index: number;
    name: string;
    endTs: number;
    initialPriceBps: number;
    liquidity: bigint;
  }): Promise<{ marketAddress: string; marketId: number; signature: string }>;
  /**
   * Resolves a rung. A market already resolved the same way returns its
   * resolution; one resolved the other way throws.
   */
  resolveRung(input: {
    marketAddress: string;
    outcome: "YES" | "NO";
  }): Promise<{ signature: string }>;
  /** Marginal YES price per market, null for markets that don't exist or have expired. */
  yesPrices(marketAddresses: string[]): Promise<(number | null)[]>;
}

/** The chain clock hasn't passed the close yet; resolve again shortly (market rules 2). */
export class MarketNotExpiredError extends Error {
  override name = "MarketNotExpiredError";
}

export interface MarketDataPort {
  /** Trusted pools for a token, deepest first is not guaranteed. */
  tokenPools(token: string): Promise<PoolSnapshot[]>;
  getPool(address: string): Promise<PoolSnapshot | null>;
  /** Finished hourly USD closes, oldest first. */
  hourlyCloses(pool: string, token: string, hours: number): Promise<number[]>;
  settlementData(request: SettlementRequest): Promise<SettlementData>;
}

export interface PythPort {
  read(feedId: string): Promise<PythPrice | null>;
}

export interface Logger {
  info(message: string, fields?: Record<string, unknown>): void;
  warn(message: string, fields?: Record<string, unknown>): void;
  error(message: string, fields?: Record<string, unknown>): void;
}

export interface Deps {
  db: Db;
  chain: ChainPort;
  data: MarketDataPort;
  pyth: PythPort;
  log: Logger;
  /** Wall clock in unix seconds. */
  now(): number;
}
