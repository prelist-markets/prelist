import Coingecko from "@coingecko/coingecko-typescript";
import type { DataClient, Fetched } from "./client";
import { addressFromId, NETWORK } from "./network";
import { parseIsoSeconds, parseUsd } from "./parse";

export interface PoolSnapshot {
  address: string;
  name: string;
  dex: string | null;
  baseToken: string | null;
  quoteToken: string | null;
  /** Total pool liquidity in USD. */
  liquidityUsd: number | null;
  baseTokenPriceUsd: number | null;
  quoteTokenPriceUsd: number | null;
  createdAt: number | null;
}

interface RawPool {
  attributes: {
    address: string;
    name: string;
    reserve_in_usd: string | null;
    base_token_price_usd: string | null;
    quote_token_price_usd: string | null;
    pool_created_at: string | null;
  };
  relationships?: {
    dex?: { data?: { id?: string } };
    base_token?: { data?: { id?: string } };
    quote_token?: { data?: { id?: string } };
  };
}

function toSnapshot(pool: RawPool): PoolSnapshot {
  const a = pool.attributes;
  const r = pool.relationships;
  return {
    address: a.address,
    name: a.name,
    dex: r?.dex?.data?.id ?? null,
    baseToken: addressFromId(r?.base_token?.data?.id),
    quoteToken: addressFromId(r?.quote_token?.data?.id),
    liquidityUsd: parseUsd(a.reserve_in_usd),
    baseTokenPriceUsd: parseUsd(a.base_token_price_usd),
    quoteTokenPriceUsd: parseUsd(a.quote_token_price_usd),
    createdAt: parseIsoSeconds(a.pool_created_at),
  };
}

/** One pool, or null when CoinGecko doesn't know it. */
export async function getPool(
  client: DataClient,
  address: string,
): Promise<Fetched<PoolSnapshot | null>> {
  const params = { network: NETWORK };
  return client.fetch(`/onchain/networks/${NETWORK}/pools/${address}`, params, async () => {
    try {
      const { data } = await client.sdk.onchain.networks.pools.getAddress(address, params);
      return toSnapshot(data);
    } catch (err) {
      if (err instanceof Coingecko.NotFoundError) return null;
      throw err;
    }
  });
}

/** First page (20) of a token's top pools. */
export async function tokenPools(
  client: DataClient,
  token: string,
): Promise<Fetched<PoolSnapshot[]>> {
  const params = { network: NETWORK, page: 1 };
  return client.fetch(`/onchain/networks/${NETWORK}/tokens/${token}/pools`, params, async () => {
    try {
      const { data } = await client.sdk.onchain.networks.tokens.pools.get(token, params);
      return data.map(toSnapshot);
    } catch (err) {
      if (err instanceof Coingecko.NotFoundError) return [];
      throw err;
    }
  });
}
