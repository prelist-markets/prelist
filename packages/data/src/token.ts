import Coingecko from "@coingecko/coingecko-typescript";
import { wholeTokenSupply } from "@prelist/core";
import type { DataClient, Fetched } from "./client";
import { addressFromId, NETWORK } from "./network";
import { parseIsoSeconds, parseRawAmount, parseUsd } from "./parse";

export interface TokenSnapshot {
  address: string;
  symbol: string;
  name: string;
  decimals: number;
  priceUsd: number | null;
  fdvUsd: number | null;
  /** Raw on-chain supply; null if the API sent something we can't parse exactly. */
  rawTotalSupply: bigint | null;
  /** Whole tokens: raw ÷ 10^decimals (market rules 4.2). */
  totalSupply: number | null;
  /** Most liquid pool per CoinGecko, or null when the token has none. */
  topPool: string | null;
  lastTradeAt: number | null;
  /** Still on a launchpad bonding curve (not graduated). */
  onBondingCurve: boolean;
}

/** Token data, or null when CoinGecko doesn't know the token (e.g. not launched). */
export async function getToken(
  client: DataClient,
  address: string,
): Promise<Fetched<TokenSnapshot | null>> {
  const params = { network: NETWORK };
  return client.fetch(`/onchain/networks/${NETWORK}/tokens/${address}`, params, async () => {
    try {
      const { data } = await client.sdk.onchain.networks.tokens.getAddress(address, params);
      const a = data.attributes;
      const raw = parseRawAmount(a.total_supply);
      return {
        address: a.address,
        symbol: a.symbol,
        name: a.name,
        decimals: a.decimals,
        priceUsd: parseUsd(a.price_usd),
        fdvUsd: parseUsd(a.fdv_usd),
        rawTotalSupply: raw,
        totalSupply: raw === null ? null : wholeTokenSupply(raw, a.decimals),
        topPool: addressFromId(data.relationships.top_pools?.data?.[0]?.id),
        lastTradeAt: parseIsoSeconds(a.last_trade_timestamp),
        onBondingCurve: a.launchpad_details !== undefined && a.launchpad_details.completed !== true,
      };
    } catch (err) {
      if (err instanceof Coingecko.NotFoundError) return null;
      throw err;
    }
  });
}

/**
 * Aggregated on-chain USD price: CoinGecko routes to the best pool by
 * liquidity and activity. The settlement fallback source (market rules 4.3).
 */
export async function aggregatedPrice(
  client: DataClient,
  address: string,
): Promise<Fetched<number | null>> {
  const params = { network: NETWORK };
  return client.fetch(
    `/onchain/simple/networks/${NETWORK}/token_price/${address}`,
    params,
    async () => {
      const res = await client.sdk.onchain.simple.networks.tokenPrice.getAddresses(address, params);
      const prices = res.data.attributes.token_prices;
      // Solana addresses are case-sensitive, so only match exactly.
      return parseUsd(prices[address]);
    },
  );
}
