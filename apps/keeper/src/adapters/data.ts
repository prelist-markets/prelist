import {
  collectSettlementData,
  type DataClient,
  getPool,
  hourlyCloses,
  tokenPools,
} from "@prelist/data";
import type { MarketDataPort } from "../ports";

export function createDataAdapter(client: DataClient): MarketDataPort {
  return {
    tokenPools: async (token) => (await tokenPools(client, token)).value,
    getPool: async (address) => (await getPool(client, address)).value,
    hourlyCloses: async (pool, token, hours) =>
      (await hourlyCloses(client, { pool, token, hours })).closes,
    settlementData: (request) => collectSettlementData(client, request),
  };
}
