/**
 * Live check against CoinGecko: a SOL price ladder settled as if its close
 * were the last finished minute, run through the real settlement rules.
 * Needs COINGECKO_PRO_API_KEY or COINGECKO_DEMO_API_KEY (read from the
 * repo's .env.local). Run from the repo root with:
 *   pnpm --filter @prelist/data live
 */
import { decideSettlement, RULES, referencePool } from "@prelist/core";
import { collectSettlementData, DataClient, getToken, hourlyCloses, tokenPools } from "../src";

const client = new DataClient();
const token = RULES.trustedQuotes.sol;

const pools = await tokenPools(client, token);
const pool = referencePool(pools.value, token, "price");
if (!pool) throw new Error("no trusted USD pool for SOL");
console.log(
  `reference pool: ${pool.name} on ${pool.dex} (${pool.address}), $${pool.liquidityUsd?.toFixed(0)}`,
);

const settleTime = Math.floor(Date.now() / 60_000) * 60;
const data = await collectSettlementData(client, {
  kind: "price",
  settleTime,
  token,
  pool: pool.address,
});
console.log(`settle time: ${new Date(settleTime * 1000).toISOString()}`);
console.log("reference TWAP:", data.twap);
console.log(`backup pool: ${data.backup?.pool ?? "none"}`, data.backupTwap);
console.log("errors:", data.errors);

const decision = decideSettlement({
  ...data,
  now: settleTime + 60,
  crossCheck: data.crossCheck ? { ...data.crossCheck, isRecheck: false } : null,
});
console.log("decision:", decision);

const info = await getToken(client, token);
console.log(
  `supply: ${info.value?.totalSupply} (raw ${info.value?.rawTotalSupply}, ${info.value?.decimals} dp)`,
);
const hourly = await hourlyCloses(client, { pool: pool.address, token, hours: 24 });
console.log(`hourly closes: ${hourly.closes.length}, last ${hourly.closes.at(-1)}`);
