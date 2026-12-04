import { fileURLToPath } from "node:url";
import { PGlite } from "@electric-sql/pglite";
import type { PythPrice } from "@prelist/chain";
import type { TwapResult } from "@prelist/core";
import type { PoolSnapshot, SettlementData, SettlementRequest } from "@prelist/data";
import { type Db, schema } from "@prelist/db";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import type { AssetConfig } from "../src/config";
import {
  type ChainPort,
  type Deps,
  type Logger,
  type MarketDataPort,
  MarketNotExpiredError,
  type PythPort,
} from "../src/ports";

const MIGRATIONS = fileURLToPath(new URL("../../../packages/db/migrations", import.meta.url));

export const SOL = "So11111111111111111111111111111111111111112";
export const USDC = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";
export const REF_POOL = "RefPool1111111111111111111111111111111111111";
export const BACKUP_POOL = "BackupPool11111111111111111111111111111111111";
export const SOL_FEED = "ef0d8b6fda2ceba41da15d4095d1da392a0d2f8ed0c6c7bc0f4cfac8c280b56d";
export const SOL_ASSET: AssetConfig = { symbol: "SOL", mint: SOL, pythFeedId: SOL_FEED };

export async function testDb(): Promise<Db> {
  const db = drizzle({ client: new PGlite(), schema });
  await migrate(db, { migrationsFolder: MIGRATIONS });
  return db;
}

export const quietLogger: Logger = { info() {}, warn() {}, error() {} };

/** Records every call; failures can be queued per method. */
export class FakeChain implements ChainPort {
  authority = "Keeper1111111111111111111111111111111111111";
  readonly markets = new Map<string, { created: number; resolved: "YES" | "NO" | null }>();
  readonly createCalls: { ladderId: string; index: number; name: string; endTs: number }[] = [];
  readonly resolveCalls: { marketAddress: string; outcome: "YES" | "NO" }[] = [];
  failCreateAt: number | null = null;
  notExpiredTimes = 0;
  failResolveAfter: number | null = null;

  async createRung(input: Parameters<ChainPort["createRung"]>[0]) {
    this.createCalls.push(input);
    if (this.failCreateAt === input.index) {
      this.failCreateAt = null;
      throw new Error("rpc timeout");
    }
    const marketAddress = `Market-${input.ladderId.slice(0, 8)}-${input.index}`;
    const existing = this.markets.get(marketAddress);
    if (!existing) this.markets.set(marketAddress, { created: Date.now(), resolved: null });
    return { marketAddress, marketId: 1000 + input.index, signature: `create-${marketAddress}` };
  }

  async resolveRung(input: { marketAddress: string; outcome: "YES" | "NO" }) {
    if (this.notExpiredTimes > 0) {
      this.notExpiredTimes -= 1;
      throw new MarketNotExpiredError("not yet");
    }
    if (this.failResolveAfter !== null && this.resolveCalls.length >= this.failResolveAfter) {
      this.failResolveAfter = null;
      throw new Error("rpc dropped");
    }
    this.resolveCalls.push(input);
    const market = this.markets.get(input.marketAddress);
    if (!market) throw new Error(`unknown market ${input.marketAddress}`);
    if (market.resolved && market.resolved !== input.outcome)
      throw new Error("resolved the other way");
    market.resolved = input.outcome;
    return { signature: `resolve-${input.marketAddress}` };
  }

  async yesPrices(addresses: string[]) {
    return addresses.map((a) => (this.markets.has(a) ? 0.5 : null));
  }
}

export const twap = (value: number, valid = true): TwapResult => ({
  value: valid ? value : null,
  coverage: valid ? 1 : 0.2,
  minutes: 5,
  valid,
});

export class FakeData implements MarketDataPort {
  spot = 150;
  /** What the next settlementData call returns; mutate between calls to simulate new data. */
  settlement: Omit<SettlementData, "kind" | "settleTime"> = priceSettlement(150);
  readonly settlementCalls: SettlementRequest[] = [];

  async tokenPools(): Promise<PoolSnapshot[]> {
    const pool = (address: string, liquidityUsd: number, quote: string): PoolSnapshot => ({
      address,
      name: "SOL / USDC",
      dex: "orca",
      baseToken: SOL,
      quoteToken: quote,
      liquidityUsd,
      baseTokenPriceUsd: this.spot,
      quoteTokenPriceUsd: 1,
      createdAt: 1_700_000_000,
    });
    return [
      pool("Spoof111", 2e9, "FakeToken"),
      pool(REF_POOL, 17e6, USDC),
      pool(BACKUP_POOL, 10e6, USDC),
    ];
  }

  async getPool(address: string) {
    return (await this.tokenPools()).find((p) => p.address === address) ?? null;
  }

  async hourlyCloses(_pool: string, _token: string, hours: number) {
    // Alternating ±1% moves: a steady, known volatility.
    return Array.from({ length: hours }, (_, i) => this.spot * (i % 2 === 0 ? 1 : 1.01));
  }

  async settlementData(request: SettlementRequest): Promise<SettlementData> {
    this.settlementCalls.push(request);
    return { kind: request.kind, settleTime: request.settleTime, ...this.settlement };
  }
}

/** Price ladder settlement inputs whose reference and backup pools agree unless told otherwise. */
export function priceSettlement(
  value: number,
  options: { valid?: boolean; backup?: number; liquidity?: number } = {},
): Omit<SettlementData, "kind" | "settleTime"> {
  const reference = twap(value, options.valid ?? true);
  const backupValue = options.backup ?? value;
  const backup = twap(backupValue);
  return {
    reference: {
      pool: REF_POOL,
      counterToken: USDC,
      twap: reference,
      candles: [{ time: 0, close: value }],
    },
    poolLiquidityUsd: options.liquidity ?? 17e6,
    backup: { pool: BACKUP_POOL, counterToken: USDC, twap: backup, candles: [] },
    solUsd: null,
    twap: reference,
    backupTwap: backup,
    crossCheck: { source: "backup-twap", priceUsd: backupValue },
    sources: [{ endpoint: "/fake", params: {}, fetchedAt: "2026-12-11T16:01:00Z" }],
    errors: [],
  };
}

export class FakePyth implements PythPort {
  /** Returns the price for a read at the current clock. */
  constructor(private readonly quote: () => PythPrice | null) {}
  async read() {
    return this.quote();
  }
}

export interface TestKit extends Deps {
  chain: FakeChain;
  data: FakeData;
  clock: { now: number };
  pythPrice: { value: number; publishLag: number } | null;
}

export async function kit(startAt: number): Promise<TestKit> {
  const clock = { now: startAt };
  const k: TestKit = {
    db: await testDb(),
    chain: new FakeChain(),
    data: new FakeData(),
    // Reads whatever price the test has set at the time of the read.
    pyth: new FakePyth(() =>
      k.pythPrice
        ? {
            feedId: SOL_FEED,
            account: "7UVimffxr9ow1uXYxsr4LHAcV58mLzhmwaeKvJ1pjLiE",
            priceUsd: k.pythPrice.value,
            confUsd: 0.05,
            publishTime: clock.now - k.pythPrice.publishLag,
            postedSlot: 400_000_000 + clock.now,
            verification: "full",
          }
        : null,
    ),
    log: quietLogger,
    clock,
    now: () => clock.now,
    pythPrice: { value: 150, publishLag: 2 },
  };
  return k;
}
