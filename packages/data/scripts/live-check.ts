/**
 * Live check against CoinGecko: SOL's reference pool, the last finished
 * 5-minute TWAP and its inputs. Needs COINGECKO_PRO_API_KEY or
 * COINGECKO_DEMO_API_KEY (read from the repo's .env.local). Run with:
 *   pnpm --filter @prelist/data live
 */
import { computeTwap, RULES } from "@prelist/core";
import {
  aggregatedPrice,
  DataClient,
  getToken,
  hourlyCloses,
  minuteCandles,
  pickReferencePool,
  tokenPools,
  WRAPPED_SOL_MINT,
} from "../src";

const client = new DataClient();
const token = WRAPPED_SOL_MINT;

const pools = await tokenPools(client, token);
const pool = pickReferencePool(pools.value, token, "usd");
if (!pool) throw new Error("no USD pool for SOL");
console.log(
  `reference pool: ${pool.name} on ${pool.dex} (${pool.address}), $${pool.liquidityUsd?.toFixed(0)}`,
);

const end = Math.floor(Date.now() / 60_000) * 60;
const start = end - RULES.priceLadder.twapWindowSeconds;
const { candles } = await minuteCandles(client, {
  pool: pool.address,
  token,
  from: start - RULES.settlement.lookbackSeconds,
  to: end,
});
const twap = computeTwap({ windowStart: start, windowEnd: end, candles });
console.log(
  `candles: ${candles.length}; 5-min TWAP to ${new Date(end * 1000).toISOString()}:`,
  twap,
);

const price = await aggregatedPrice(client, token);
console.log(`aggregated price: ${price.value}`);
const info = await getToken(client, token);
console.log(
  `supply: ${info.value?.totalSupply} (raw ${info.value?.rawTotalSupply}, ${info.value?.decimals} dp)`,
);
const hourly = await hourlyCloses(client, { pool: pool.address, token, hours: 24 });
console.log(`hourly closes: ${hourly.closes.length}, last ${hourly.closes.at(-1)}`);
