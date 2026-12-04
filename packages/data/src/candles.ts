import Coingecko from "@coingecko/coingecko-typescript";
import type { Candle } from "@prelist/core";
import type { DataClient, Source } from "./client";
import { DataError } from "./errors";
import { NETWORK } from "./network";
import { parseOhlcvList } from "./parse";

/** API maximum per call. */
const PAGE_LIMIT = 1000;
/** Guard against a misbehaving cursor; 10 pages is about a week of minutes. */
const MAX_PAGES = 10;

export interface CandleRange {
  pool: string;
  /**
   * The token to price, in the pool's other token. Passed explicitly because the API
   * defaults to the pool's base token, which may be the other side.
   */
  token: string;
  /** Inclusive start, unix seconds, whole minute. */
  from: number;
  /** Exclusive end, unix seconds, whole minute. */
  to: number;
}

/**
 * Finished 1-minute candles for `[from, to)`, oldest first, priced in the pool's other token:
 * the pool's own exchange rate (market rules 4.1). In USD mode the API multiplies that rate by
 * its own aggregated price for the other token, an input the rules don't allow. Minutes with no
 * trades are absent (the API skips them), which is what coverage counts.
 * The minute still in progress is dropped: its close isn't final.
 */
export async function minuteCandles(
  client: DataClient,
  range: CandleRange,
): Promise<{ candles: Candle[]; sources: Source[] }> {
  const { pool, token, from, to } = range;
  if (from % 60 !== 0 || to % 60 !== 0 || to <= from) {
    throw new RangeError("candle range must be whole minutes with end after start");
  }

  const closes = new Map<number, number>();
  const sources: Source[] = [];
  // before_timestamp includes the candle containing it, so to − 1 selects the last minute in range.
  let before = to - 1;

  for (let page = 0; page < MAX_PAGES; page++) {
    const params = {
      network: NETWORK,
      pool_address: pool,
      aggregate: "1",
      before_timestamp: before,
      limit: PAGE_LIMIT,
      currency: "token",
      token,
      include_empty_intervals: false,
    } as const;
    const { value, source } = await client.fetch(
      `/onchain/networks/${NETWORK}/pools/${pool}/ohlcv/minute`,
      params,
      async () => {
        try {
          return await client.sdk.onchain.networks.pools.ohlcv.getTimeframe("minute", params);
        } catch (err) {
          // An unknown pool has no candles; coverage then decides, not a crash.
          if (err instanceof Coingecko.NotFoundError) return null;
          throw err;
        }
      },
    );
    sources.push(source);
    if (value === null) break;

    const rows = parseOhlcvList(value.data.attributes.ohlcv_list);
    if (rows.length === 0) break;

    const finishedBefore = Math.floor(Date.parse(source.fetchedAt) / 1000);
    let oldest = Number.POSITIVE_INFINITY;
    for (const row of rows) {
      if (row.time % 60 !== 0)
        throw new DataError(`minute candle at ${row.time} is not minute-aligned`);
      oldest = Math.min(oldest, row.time);
      if (row.time >= from && row.time < to && row.time + 60 <= finishedBefore) {
        closes.set(row.time, row.close);
      }
    }
    if (oldest <= from || rows.length < PAGE_LIMIT) break;
    before = oldest - 1;
  }

  const candles = [...closes]
    .map(([time, close]) => ({ time, close }))
    .sort((a, b) => a.time - b.time);
  return { candles, sources };
}

/**
 * The last `hours` finished hourly closes in the pool's other token, oldest first, for
 * volatility, which only uses their ratios.
 * Empty hours are filled with the previous close (a zero return), which is
 * the honest reading of an hour with no trades.
 */
export async function hourlyCloses(
  client: DataClient,
  input: { pool: string; token: string; hours: number },
): Promise<{ closes: number[]; source: Source }> {
  const { pool, token, hours } = input;
  if (!Number.isInteger(hours) || hours < 3 || hours > PAGE_LIMIT - 1) {
    throw new RangeError(`hours must be an integer in [3, ${PAGE_LIMIT - 1}]`);
  }
  const params = {
    network: NETWORK,
    pool_address: pool,
    aggregate: "1",
    limit: hours + 1,
    currency: "token",
    token,
    include_empty_intervals: true,
  } as const;
  const { value, source } = await client.fetch(
    `/onchain/networks/${NETWORK}/pools/${pool}/ohlcv/hour`,
    params,
    () => client.sdk.onchain.networks.pools.ohlcv.getTimeframe("hour", params),
  );
  const finishedBefore = Math.floor(Date.parse(source.fetchedAt) / 1000);
  const closes = parseOhlcvList(value.data.attributes.ohlcv_list)
    .filter((row) => row.time + 3600 <= finishedBefore)
    .sort((a, b) => a.time - b.time)
    .slice(-hours)
    .map((row) => row.close);
  return { closes, source };
}
