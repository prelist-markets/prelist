import { counterToken, isTrustedPool, launchSettlement, RULES } from "@prelist/core";
import type { DataClient, Source } from "./client";
import { NETWORK } from "./network";
import { parseOhlcvList } from "./parse";
import { tokenPools } from "./pools";
import { getToken } from "./token";

/** One minute or hour of a pool: [unix seconds, close in the counter token, volume]. */
export type OhlcvPoint = [time: number, close: number, volume: number];

export interface ReplayPool {
  address: string;
  name: string;
  dex: string | null;
  /** The pool's other token, which closes are priced in. */
  counterToken: string;
  /** Null for pools CoinGecko has no creation date for, mostly old ones. */
  createdAt: number | null;
  /** Minute candles in `[settleTime − window − lookback, settleTime)`, oldest first. */
  candles: OhlcvPoint[];
}

/**
 * Everything a launch replay reads from CoinGecko, recorded once so the settlement engine can
 * run on it again at any time and anyone can audit the inputs.
 */
export interface ReplayInputs {
  mint: string;
  symbol: string;
  name: string;
  /** Whole tokens, read when recorded: CoinGecko has no historical supply. */
  totalSupply: number | null;
  /** First hour with a trade in each of the earliest trusted pools, unix seconds. */
  firstTrades: { pool: string; hour: number | null }[];
  settleTime: number;
  /** The token's top trusted pools by today's liquidity. */
  pools: ReplayPool[];
  /** SOL's deepest pools against USDC or USDT, recorded when a candidate is priced in SOL. */
  solPools: ReplayPool[];
  sources: Source[];
  recordedAt: string;
}

/** Earliest trusted pools checked for the first trade; later pools rarely trade first. */
const FIRST_TRADE_POOLS = 3;
/** SOL pools recorded for converting SOL prices; the busiest in the window is used. */
const SOL_POOLS = 3;
const HOUR = 3600;
const PAGE_LIMIT = 1000;

async function ohlcv(
  client: DataClient,
  input: {
    pool: string;
    token: string;
    timeframe: "minute" | "hour";
    before: number;
    limit: number;
  },
): Promise<{ points: OhlcvPoint[]; source: Source }> {
  const params = {
    network: NETWORK,
    pool_address: input.pool,
    aggregate: "1",
    before_timestamp: input.before,
    limit: input.limit,
    currency: "token",
    token: input.token,
    include_empty_intervals: false,
  } as const;
  const { value, source } = await client.fetch(
    `/onchain/networks/${NETWORK}/pools/${input.pool}/ohlcv/${input.timeframe}`,
    params,
    () => client.sdk.onchain.networks.pools.ohlcv.getTimeframe(input.timeframe, params),
  );
  const points = parseOhlcvList(value.data.attributes.ohlcv_list)
    .map((row): OhlcvPoint => [row.time, row.close, row.volume])
    .sort((a, b) => a[0] - b[0]);
  return { points, source };
}

/**
 * The first hour with a trade in a pool, searching the 999 hours after its creation. Pools are
 * often created days before trading opens, so creation time alone overstates how early a token
 * launched.
 */
async function firstTradeHour(
  client: DataClient,
  pool: string,
  token: string,
  createdAt: number,
  sources: Source[],
): Promise<number | null> {
  const start = Math.floor(createdAt / HOUR) * HOUR;
  const { points, source } = await ohlcv(client, {
    pool,
    token,
    timeframe: "hour",
    before: start + (PAGE_LIMIT - 1) * HOUR,
    limit: PAGE_LIMIT,
  });
  sources.push(source);
  const first = points.find(([time]) => time >= start);
  return first ? first[0] : null;
}

/**
 * Records a past launch's settlement inputs. The launch time is the first hour with a trade in a
 * trusted pool; the settlement time follows from it (market rules 3.2).
 */
export async function recordReplayInputs(client: DataClient, mint: string): Promise<ReplayInputs> {
  const sources: Source[] = [];
  const token = await getToken(client, mint);
  sources.push(token.source);
  if (!token.value) throw new Error(`CoinGecko doesn't know ${mint}`);
  const pools = await tokenPools(client, mint);
  sources.push(pools.source);

  const trusted = pools.value.filter((pool) => isTrustedPool(pool, mint, "launch"));
  const dated = trusted.filter(
    (pool): pool is typeof pool & { createdAt: number } => pool.createdAt !== null,
  );
  const earliest = [...dated].sort((a, b) => a.createdAt - b.createdAt).slice(0, FIRST_TRADE_POOLS);
  const firstTrades = await Promise.all(
    earliest.map(async (pool) => ({
      pool: pool.address,
      hour: await firstTradeHour(client, pool.address, mint, pool.createdAt, sources),
    })),
  );
  const hours = firstTrades.map((t) => t.hour).filter((h): h is number => h !== null);
  if (hours.length === 0) throw new Error(`no trade found for ${mint}`);
  const settleTime = launchSettlement(Math.min(...hours));

  const window = RULES.launchLadder.twapWindowSeconds + RULES.settlement.lookbackSeconds;
  const record = async (pool: (typeof trusted)[number], priced: string): Promise<ReplayPool> => {
    const { points, source } = await ohlcv(client, {
      pool: pool.address,
      token: priced,
      timeframe: "minute",
      before: settleTime - 1,
      limit: window / 60,
    });
    sources.push(source);
    return {
      address: pool.address,
      name: pool.name,
      dex: pool.dex,
      counterToken: counterToken(pool, priced) ?? "",
      createdAt: pool.createdAt,
      candles: points.filter(([time]) => time >= settleTime - window && time < settleTime),
    };
  };

  // Every trusted pool on the first page (top 20 by today's liquidity). CoinGecko's creation dates
  // are unreliable for old pools (some show a later re-index date), so none are filtered by date:
  // a pool that didn't exist yet has no candles in the window, and coverage rules it out.
  const recorded = await Promise.all(trusted.map((pool) => record(pool, mint)));

  let solPools: ReplayPool[] = [];
  const sol = RULES.trustedQuotes.sol;
  if (recorded.some((pool) => pool.counterToken === sol)) {
    const listed = await tokenPools(client, sol);
    sources.push(listed.source);
    const usd = listed.value.filter((p) => isTrustedPool(p, sol, "price")).slice(0, SOL_POOLS);
    solPools = await Promise.all(usd.map((pool) => record(pool, sol)));
  }

  return {
    mint,
    symbol: token.value.symbol,
    name: token.value.name,
    totalSupply: token.value.totalSupply,
    firstTrades,
    settleTime,
    pools: recorded,
    solPools,
    sources,
    recordedAt: new Date(client.now()).toISOString(),
  };
}
