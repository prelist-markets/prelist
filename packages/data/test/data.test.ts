import { decideSettlement } from "@prelist/core";
import { describe, expect, it } from "vitest";
import { hourlyCloses, minuteCandles } from "../src/candles";
import { DataError } from "../src/errors";
import { WRAPPED_SOL_MINT } from "../src/network";
import { getPool, pickReferencePool, tokenPools } from "../src/pools";
import { collectSettlementData } from "../src/settlement";
import { aggregatedPrice, getToken } from "../src/token";
import { fakeApi, fixture, ohlcvBody } from "./fake-api";

const SOL = WRAPPED_SOL_MINT;
const USDC = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";
const JUP = "JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN";
const SOL_USDC = "58oQChx4yWmvKdwLLZzBi4ChoCc2fqCUWBkwMihLYQo2";
const OHLCV = /\/ohlcv\/minute$/;
const LATER = 1_900_000_000_000;

const notFound = { status: 404, body: { error: "not found" } };
const serverError = { status: 500, body: { error: "boom" } };

function poolBody(p: {
  address: string;
  base: string;
  quote: string;
  reserve: string;
  created: string;
}) {
  return {
    id: `solana_${p.address}`,
    type: "pool",
    attributes: {
      address: p.address,
      name: "X / Y",
      reserve_in_usd: p.reserve,
      base_token_price_usd: "1",
      quote_token_price_usd: "1",
      pool_created_at: p.created,
    },
    relationships: {
      base_token: { data: { id: `solana_${p.base}`, type: "token" } },
      quote_token: { data: { id: `solana_${p.quote}`, type: "token" } },
      dex: { data: { id: "raydium", type: "dex" } },
    },
  };
}

/** Serves 1-minute candles from `closes` honouring before_timestamp and limit, newest first. */
function candleServer(closes: Map<number, number>) {
  return (url: URL) => {
    const before = Number(url.searchParams.get("before_timestamp"));
    const limit = Number(url.searchParams.get("limit"));
    const rows = [...closes]
      .filter(([t]) => t <= before)
      .sort((a, b) => b[0] - a[0])
      .slice(0, limit);
    return ohlcvBody(rows);
  };
}

describe("minuteCandles", () => {
  // Fixture: five real SOL/USDC minutes, 1796324100 … 1796324340.
  const range = { pool: SOL_USDC, token: SOL, from: 1796324100, to: 1796324400 };

  it("asks for USD prices of our token, gaps skipped, ending at the last minute in range", async () => {
    const api = fakeApi([[OHLCV, () => fixture("ohlcv-minute")]], LATER);
    const { candles, sources } = await minuteCandles(api.client, range);

    expect(candles.map((c) => c.time)).toEqual([
      1796324100, 1796324160, 1796324220, 1796324280, 1796324340,
    ]);
    const q = api.calls[0]?.searchParams;
    expect(q?.get("currency")).toBe("usd");
    expect(q?.get("token")).toBe(SOL);
    expect(q?.get("include_empty_intervals")).toBe("false");
    expect(q?.get("aggregate")).toBe("1");
    expect(q?.get("before_timestamp")).toBe("1796324399");
    expect(q?.get("limit")).toBe("1000");
    expect(sources).toHaveLength(1);
    expect(sources[0]?.endpoint).toBe(`/onchain/networks/solana/pools/${SOL_USDC}/ohlcv/minute`);
    expect(sources[0]?.fetchedAt).toBe(new Date(LATER).toISOString());
  });

  it("drops the minute still in progress", async () => {
    const api = fakeApi([[OHLCV, () => fixture("ohlcv-minute")]], 1796324370_000);
    const { candles } = await minuteCandles(api.client, range);
    expect(candles.at(-1)?.time).toBe(1796324280);
  });

  it("drops candles outside the range", async () => {
    const api = fakeApi([[OHLCV, () => fixture("ohlcv-minute")]], LATER);
    const { candles } = await minuteCandles(api.client, {
      ...range,
      from: 1796324220,
      to: 1796324340,
    });
    expect(candles.map((c) => c.time)).toEqual([1796324220, 1796324280]);
  });

  it("pages back without repeating a candle", async () => {
    const to = 1796400000;
    const from = to - 1500 * 60;
    const closes = new Map<number, number>();
    for (let t = from - 600; t < to; t += 60) closes.set(t, 100 + (t % 7));
    const api = fakeApi([[OHLCV, candleServer(closes)]], LATER);

    const { candles, sources } = await minuteCandles(api.client, {
      pool: SOL_USDC,
      token: SOL,
      from,
      to,
    });
    expect(candles).toHaveLength(1500);
    expect(candles[0]?.time).toBe(from);
    expect(new Set(candles.map((c) => c.time)).size).toBe(1500);
    expect(sources).toHaveLength(2);
    expect(api.calls[1]?.searchParams.get("before_timestamp")).toBe(String(to - 1000 * 60 - 1));
  });

  it("rejects malformed rows", async () => {
    const api = fakeApi(
      [[OHLCV, () => ({ data: { attributes: { ohlcv_list: [[1796324100, 1, 1]] } } })]],
      LATER,
    );
    await expect(minuteCandles(api.client, range)).rejects.toBeInstanceOf(DataError);
  });

  it("rejects ranges that aren't whole minutes", async () => {
    const api = fakeApi([], LATER);
    await expect(minuteCandles(api.client, { ...range, from: range.from + 1 })).rejects.toThrow(
      RangeError,
    );
  });
});

describe("hourlyCloses", () => {
  it("returns finished hours oldest first and fills empty hours", async () => {
    const now = 1796400000 + 1800; // half way through an hour
    const rows: [number, number][] = [];
    for (let i = 0; i <= 5; i++) rows.push([1796400000 - i * 3600, 100 + i]);
    const api = fakeApi([[/\/ohlcv\/hour$/, () => ohlcvBody(rows)]], now * 1000);

    const { closes } = await hourlyCloses(api.client, { pool: SOL_USDC, token: SOL, hours: 4 });
    expect(closes).toEqual([104, 103, 102, 101]);
    expect(api.calls[0]?.searchParams.get("include_empty_intervals")).toBe("true");
  });
});

describe("getToken", () => {
  it("reads supply in whole tokens from the raw amount", async () => {
    const api = fakeApi([[/\/tokens\/[^/]+$/, () => fixture("token")]], LATER);
    const { value } = await getToken(api.client, JUP);
    expect(value?.rawTotalSupply).toBe(6861485400242625n);
    expect(value?.totalSupply).toBeCloseTo(6861485400.242625, 6);
    expect(value?.decimals).toBe(6);
    expect(value?.topPool).toBe("C8Gr6AUuq9hEdSYJzoEpNcdjpojPZwqG5MtQbeouNNwg");
    expect(value?.onBondingCurve).toBe(false);
  });

  it("keeps supplies beyond float precision exact", async () => {
    const body = fixture("token") as { data: { attributes: Record<string, unknown> } };
    body.data.attributes.total_supply = "8799426380196533246.0";
    body.data.attributes.decimals = 5;
    const api = fakeApi([[/\/tokens\//, () => body]], LATER);
    const { value } = await getToken(api.client, JUP);
    expect(value?.rawTotalSupply).toBe(8799426380196533246n);
    expect(value?.totalSupply).toBeCloseTo(87994263801965.33, 1);
  });

  it("treats a supply it can't parse exactly as unknown", async () => {
    const body = fixture("token") as { data: { attributes: Record<string, unknown> } };
    body.data.attributes.total_supply = "8.8e18";
    const api = fakeApi([[/\/tokens\//, () => body]], LATER);
    expect((await getToken(api.client, JUP)).value?.totalSupply).toBeNull();
  });

  it("returns null for an unknown token", async () => {
    const api = fakeApi([[/\/tokens\//, () => notFound]], LATER);
    expect((await getToken(api.client, JUP)).value).toBeNull();
  });
});

describe("aggregatedPrice", () => {
  it("reads the routed price", async () => {
    const api = fakeApi([[/token_price/, () => fixture("token-price")]], LATER);
    expect((await aggregatedPrice(api.client, SOL)).value).toBeCloseTo(67.2794975, 6);
  });

  it("returns null when the token isn't priced", async () => {
    const api = fakeApi([[/token_price/, () => fixture("token-price")]], LATER);
    expect((await aggregatedPrice(api.client, JUP)).value).toBeNull();
  });
});

describe("pools", () => {
  it("parses a pool", async () => {
    const api = fakeApi([[/\/pools\/[^/]+$/, () => fixture("pool")]], LATER);
    const { value } = await getPool(api.client, SOL_USDC);
    expect(value).toMatchObject({
      address: SOL_USDC,
      baseToken: SOL,
      quoteToken: USDC,
      dex: "raydium",
    });
    expect(value?.liquidityUsd).toBeCloseTo(10152804.5558, 3);
    expect(value?.createdAt).toBe(Date.parse("2026-05-01T00:00:00Z") / 1000);
  });

  it("picks the deepest USD pool and ignores spoofed liquidity", async () => {
    const api = fakeApi([[/\/tokens\/[^/]+\/pools$/, () => fixture("token-pools")]], LATER);
    const { value: pools } = await tokenPools(api.client, SOL);
    // The fixture leads with a fake "MONERO / SOL" pool claiming about $2.1B.
    expect(Math.max(...pools.map((p) => p.liquidityUsd ?? 0))).toBeGreaterThan(1e9);
    const usd = pickReferencePool(pools, SOL, "usd");
    expect(usd?.name).toBe("SOL / USDC");
    expect(usd?.dex).toBe("orca");
    expect(pickReferencePool(pools, SOL, "usd-or-sol")?.address).toBe(usd?.address);
  });

  it("accepts the token on either side and SOL pairs only when asked", () => {
    const pool = (address: string, base: string, quote: string, liquidityUsd: number) => ({
      address,
      name: "",
      dex: null,
      baseToken: base,
      quoteToken: quote,
      liquidityUsd,
      baseTokenPriceUsd: null,
      quoteTokenPriceUsd: null,
      createdAt: null,
    });
    const pools = [
      pool("a", USDC, JUP, 200_000),
      pool("b", JUP, SOL, 900_000),
      pool("c", JUP, "Fake", 9e9),
    ];
    expect(pickReferencePool(pools, JUP, "usd")?.address).toBe("a");
    expect(pickReferencePool(pools, JUP, "usd-or-sol")?.address).toBe("b");
    expect(pickReferencePool([], JUP, "usd")).toBeNull();
  });
});

describe("collectSettlementData", () => {
  const T = 1796400000; // a whole minute
  const now = T + 90;

  function priceLadderApi(candles: (url: URL) => unknown) {
    return fakeApi(
      [
        [OHLCV, candles],
        [/\/pools\/[^/]+$/, () => fixture("pool")],
        [/token_price/, () => fixture("token-price")],
      ],
      now * 1000,
    );
  }

  it("settles a price ladder from a full 5-minute window", async () => {
    const closes = new Map<number, number>();
    for (let t = T - 3900; t < T - 300; t += 60) closes.set(t, 99);
    for (const [i, c] of [100, 101, 102, 103, 104].entries()) closes.set(T - 300 + i * 60, c);
    const api = priceLadderApi(candleServer(closes));

    const data = await collectSettlementData(api.client, {
      kind: "price",
      settleTime: T,
      token: SOL,
      pool: SOL_USDC,
    });
    expect(data.twap).toMatchObject({ value: 102, coverage: 1, valid: true });
    expect(data.poolLiquidityUsd).toBeGreaterThan(50_000);
    expect(data.aggregatedPriceUsd).toBeCloseTo(67.28, 2);
    expect(data.errors).toEqual([]);
    expect(data.sources.map((s) => s.endpoint)).toHaveLength(3);
    expect(data).not.toHaveProperty("launched");
    // The candle range covers the one-hour carry-forward lookback.
    expect(
      api.calls.find((u) => OHLCV.test(u.pathname))?.searchParams.get("before_timestamp"),
    ).toBe(String(T - 1));

    expect(decideSettlement({ ...data, now })).toEqual({
      type: "resolve",
      value: 102,
      source: "twap",
      fallback: null,
    });
  });

  it("leaves the TWAP unknown when candles fail, so the rules retry", async () => {
    const api = priceLadderApi(() => serverError);
    const data = await collectSettlementData(api.client, {
      kind: "price",
      settleTime: T,
      token: SOL,
      pool: SOL_USDC,
    });
    expect(data.twap).toBeNull();
    expect(data.errors[0]).toMatch(/^candles:/);
    expect(decideSettlement({ ...data, now })).toMatchObject({
      type: "retry",
      reason: "low-coverage",
    });
  });

  it("throws on configuration errors instead of hiding them", async () => {
    const api = priceLadderApi(() => ({ status: 401, body: { error: "bad key" } }));
    await expect(
      collectSettlementData(api.client, {
        kind: "price",
        settleTime: T,
        token: SOL,
        pool: SOL_USDC,
      }),
    ).rejects.toThrow();
  });

  describe("launch ladders", () => {
    const TOKEN = "NewToken1111111111111111111111111111111111";
    const POOL = "NewPool11111111111111111111111111111111111";
    const tokenBody = () => {
      const body = fixture("token") as { data: { attributes: Record<string, unknown> } };
      Object.assign(body.data.attributes, {
        address: TOKEN,
        total_supply: "1000000000000000",
        decimals: 6,
      });
      return body;
    };
    const pool = (created: string) =>
      poolBody({ address: POOL, base: TOKEN, quote: SOL, reserve: "400000", created });

    function launchApi(created: string, tokenRoute: (url: URL) => unknown = tokenBody) {
      const closes = new Map<number, number>();
      for (let t = T - 1800; t < T; t += 60) closes.set(t, 0.25);
      return fakeApi(
        [
          [OHLCV, candleServer(closes)],
          [/\/tokens\/[^/]+\/pools$/, () => ({ data: [pool(created)] })],
          [/\/tokens\/[^/]+$/, tokenRoute],
          [/\/pools\/[^/]+$/, () => ({ data: pool(created) })],
          [
            /token_price/,
            () => ({
              data: { id: "x", type: "simple_token_price", attributes: { token_prices: {} } },
            }),
          ],
        ],
        now * 1000,
      );
    }

    it("finds the pool at T and values FDV from a 30-minute TWAP", async () => {
      const api = launchApi("2026-12-01T00:00:00Z");
      const data = await collectSettlementData(api.client, {
        kind: "launch",
        settleTime: T,
        token: TOKEN,
        pool: null,
      });
      expect(data.pool).toBe(POOL);
      expect(data.launched).toBe(true);
      expect(data.totalSupply).toBe(1_000_000_000);
      expect(data.twap).toMatchObject({ value: 0.25, valid: true, minutes: 30 });
      expect(decideSettlement({ ...data, now })).toMatchObject({
        type: "resolve",
        value: 250_000_000,
      });
    });

    it("is not launched when CoinGecko doesn't know the token", async () => {
      const api = launchApi("2026-12-01T00:00:00Z", () => notFound);
      const data = await collectSettlementData(api.client, {
        kind: "launch",
        settleTime: T,
        token: TOKEN,
        pool: null,
      });
      expect(data.launched).toBe(false);
      expect(decideSettlement({ ...data, now })).toEqual({
        type: "resolve-all-no",
        reason: "not-launched",
      });
    });

    it("is not launched when the only pool opened after T", async () => {
      const api = launchApi(new Date((T + 60) * 1000).toISOString());
      const data = await collectSettlementData(api.client, {
        kind: "launch",
        settleTime: T,
        token: TOKEN,
        pool: null,
      });
      expect(data.launched).toBe(false);
    });

    it("never reports 'not launched' when the API is failing", async () => {
      const api = launchApi("2026-12-01T00:00:00Z", () => serverError);
      await expect(
        collectSettlementData(api.client, {
          kind: "launch",
          settleTime: T,
          token: TOKEN,
          pool: null,
        }),
      ).rejects.toThrow();
    });
  });
});
