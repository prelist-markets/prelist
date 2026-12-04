import { decideSettlement, RULES, type SettlementInput } from "@prelist/core";
import { describe, expect, it } from "vitest";
import { hourlyCloses, minuteCandles } from "../src/candles";
import { DataError } from "../src/errors";
import { getPool, tokenPools } from "../src/pools";
import { collectSettlementData, type SettlementData } from "../src/settlement";
import { getToken } from "../src/token";
import { fakeApi, fixture, ohlcvBody } from "./fake-api";

const SOL = RULES.trustedQuotes.sol;
const USDC = RULES.trustedQuotes.usd[0];
const JUP = "JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN";
/** Raydium SOL/USDC, $10.2M in the fixtures. */
const SOL_USDC = "58oQChx4yWmvKdwLLZzBi4ChoCc2fqCUWBkwMihLYQo2";
/** Orca SOL/USDC, $17.0M in the fixtures: the deepest other trusted pool. */
const SOL_USDC_ORCA = "Czfq3xZZDmsdGdUyrNLtRhGc47cXcZtLG4crryfu44zE";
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

  it("asks for our token's price in the pool's other token, gaps skipped, up to the range end", async () => {
    const api = fakeApi([[OHLCV, () => fixture("ohlcv-minute")]], LATER);
    const { candles, sources } = await minuteCandles(api.client, range);

    expect(candles.map((c) => c.time)).toEqual([
      1796324100, 1796324160, 1796324220, 1796324280, 1796324340,
    ]);
    const q = api.calls[0]?.searchParams;
    // USD mode multiplies the pool's rate by CoinGecko's own price for the other token.
    expect(q?.get("currency")).toBe("token");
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
    expect(api.calls[0]?.searchParams.get("currency")).toBe("token");
  });
});

describe("getToken", () => {
  it("reads supply in whole tokens from the raw amount", async () => {
    const api = fakeApi([[/\/tokens\/[^/]+$/, () => fixture("token")]], LATER);
    const { value } = await getToken(api.client, JUP);
    expect(value?.rawTotalSupply).toBe(6861485400242625n);
    expect(value?.totalSupply).toBeCloseTo(6861485400.242625, 6);
    expect(value?.decimals).toBe(6);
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

  it("parses a token's pools, including spoofed ones the rules must ignore", async () => {
    const api = fakeApi([[/\/tokens\/[^/]+\/pools$/, () => fixture("token-pools")]], LATER);
    const { value } = await tokenPools(api.client, SOL);
    expect(value).toHaveLength(4);
    // The fixture leads with a fake "MONERO / SOL" pool claiming about $2.1B.
    expect(value[0]?.name).toBe("MONERO / SOL");
    expect(value[0]?.liquidityUsd).toBeGreaterThan(1e9);
  });

  it("returns no pools for an unknown token", async () => {
    const api = fakeApi([[/\/pools$/, () => notFound]], LATER);
    expect((await tokenPools(api.client, JUP)).value).toEqual([]);
  });
});

/** What the keeper does: add the clock and re-check flag, then ask the rules. */
function decide(data: SettlementData, now: number, isRecheck = false) {
  const input: SettlementInput = {
    ...data,
    now,
    crossCheck: data.crossCheck ? { ...data.crossCheck, isRecheck } : null,
  };
  return decideSettlement(input);
}

describe("collectSettlementData", () => {
  const T = 1796400000; // a whole minute
  const now = T + 90;

  /** Minute closes for the hour of lookback plus the window, all `lookback`, then `window` in order. */
  function series(windowMinutes: number, lookback: number, window: number[]) {
    const closes = new Map<number, number>();
    const start = T - windowMinutes * 60;
    for (let t = start - 3600; t < start; t += 60) closes.set(t, lookback);
    for (const [i, c] of window.entries()) closes.set(start + i * 60, c);
    return closes;
  }

  function priceLadderApi(
    perPool: Record<string, (url: URL) => unknown>,
    pool = () => fixture("pool"),
  ) {
    return fakeApi(
      [
        [
          OHLCV,
          (url) => {
            const handler = Object.entries(perPool).find(([addr]) => url.pathname.includes(addr));
            return handler ? handler[1](url) : notFound;
          },
        ],
        [/\/tokens\/[^/]+\/pools$/, () => fixture("token-pools")],
        [/\/pools\/[^/]+$/, pool],
      ],
      now * 1000,
    );
  }
  const request = { kind: "price" as const, settleTime: T, token: SOL, pool: SOL_USDC };

  it("settles a price ladder from its reference pool, cross-checked by the backup pool", async () => {
    const api = priceLadderApi({
      [SOL_USDC]: candleServer(series(5, 99, [100, 101, 102, 103, 104])),
      [SOL_USDC_ORCA]: candleServer(series(5, 99, [100, 101, 102, 103, 104.1])),
    });
    const data = await collectSettlementData(api.client, request);

    expect(data.reference?.pool).toBe(SOL_USDC);
    expect(data.backup?.pool).toBe(SOL_USDC_ORCA);
    expect(data.twap).toMatchObject({ value: 102, coverage: 1, valid: true });
    expect(data.poolLiquidityUsd).toBeGreaterThan(50_000);
    expect(data.crossCheck?.source).toBe("backup-twap");
    expect(data.errors).toEqual([]);
    expect(data).not.toHaveProperty("launched");
    const ohlcvCall = api.calls.find((u) => u.pathname.includes(`${SOL_USDC}/ohlcv`));
    expect(ohlcvCall?.searchParams.get("before_timestamp")).toBe(String(T - 1));

    const decision = decide(data, now);
    expect(decision).toMatchObject({
      type: "resolve",
      value: 102,
      source: "twap",
      fallback: null,
      crossCheck: { source: "backup-twap" },
    });
  });

  it("never picks a spoofed pool as backup", async () => {
    const api = priceLadderApi({ [SOL_USDC]: candleServer(series(5, 100, [100])) });
    const data = await collectSettlementData(api.client, request);
    expect(data.backup?.pool).toBe(SOL_USDC_ORCA);
  });

  it("waits when the reference pool and backup pool disagree", async () => {
    const api = priceLadderApi({
      [SOL_USDC]: candleServer(series(5, 100, [100, 100, 100, 100, 100])),
      [SOL_USDC_ORCA]: candleServer(series(5, 98, [98, 98, 98, 98, 98])),
    });
    const data = await collectSettlementData(api.client, request);
    expect(decide(data, now)).toMatchObject({ type: "wait", reason: "cross-check" });
    expect(decide(data, now, true)).toMatchObject({ type: "manual-review" });
  });

  it("falls back to the backup pool when the reference pool is thin", async () => {
    const thin = () => {
      const body = fixture("pool") as { data: { attributes: Record<string, unknown> } };
      body.data.attributes.reserve_in_usd = "1000";
      return body;
    };
    const api = priceLadderApi(
      {
        [SOL_USDC]: candleServer(series(5, 100, [100])),
        [SOL_USDC_ORCA]: candleServer(series(5, 98, [98, 99, 100, 101, 102])),
      },
      thin,
    );
    const data = await collectSettlementData(api.client, request);
    expect(decide(data, now)).toEqual({
      type: "resolve",
      value: 100,
      source: "backup-twap",
      fallback: "thin-pool",
      crossCheck: null,
    });
  });

  it("leaves the TWAP unknown when candles fail, so the rules retry", async () => {
    const api = priceLadderApi({
      [SOL_USDC]: () => serverError,
      [SOL_USDC_ORCA]: () => serverError,
    });
    const data = await collectSettlementData(api.client, request);
    expect(data.twap).toBeNull();
    expect(data.backupTwap).toBeNull();
    expect(data.errors[0]).toMatch(/^candles /);
    expect(decide(data, now)).toMatchObject({ type: "retry", reason: "low-coverage" });
    expect(decide(data, T + 3600)).toEqual({ type: "manual-review", reason: "no-price" });
  });

  it("throws on configuration errors instead of hiding them", async () => {
    const api = priceLadderApi({ [SOL_USDC]: () => ({ status: 401, body: { error: "bad key" } }) });
    await expect(collectSettlementData(api.client, request)).rejects.toThrow();
  });

  describe("launch ladders", () => {
    const TOKEN = "NewToken1111111111111111111111111111111111";
    const SOL_POOL = "NewSolPool111111111111111111111111111111111";
    const USD_POOL = "NewUsdPool111111111111111111111111111111111";
    const SPOOF = "Spoof11111111111111111111111111111111111111";
    const tokenBody = () => {
      const body = fixture("token") as { data: { attributes: Record<string, unknown> } };
      Object.assign(body.data.attributes, {
        address: TOKEN,
        total_supply: "1000000000000000",
        decimals: 6,
      });
      return body;
    };
    const launchRequest = { kind: "launch" as const, settleTime: T, token: TOKEN };

    function launchApi(options: {
      solPoolCreated?: string;
      tokenRoute?: (url: URL) => unknown;
      solPools?: () => unknown;
    }) {
      const created = options.solPoolCreated ?? "2026-12-01T00:00:00Z";
      const pools = [
        poolBody({ address: SPOOF, base: TOKEN, quote: "Fake", reserve: "900000000", created }),
        poolBody({ address: SOL_POOL, base: TOKEN, quote: SOL, reserve: "400000", created }),
        poolBody({ address: USD_POOL, base: TOKEN, quote: USDC, reserve: "90000", created }),
      ];
      // SOL's own pools: the deepest USDC pair prices SOL at 100 USDC.
      const solPools = [
        poolBody({
          address: SOL_USDC_ORCA,
          base: SOL,
          quote: USDC as string,
          reserve: "17000000",
          created,
        }),
        poolBody({
          address: SOL_USDC,
          base: SOL,
          quote: USDC as string,
          reserve: "10000000",
          created,
        }),
      ];
      return fakeApi(
        [
          [
            OHLCV,
            (url) => {
              // 0.0025 SOL a token is $0.25 at $100 a SOL.
              if (url.pathname.includes(SOL_POOL)) {
                return candleServer(series(30, 0.0025, Array(30).fill(0.0025)))(url);
              }
              if (url.pathname.includes(SOL_USDC_ORCA)) {
                return candleServer(series(30, 100, Array(30).fill(100)))(url);
              }
              return candleServer(series(30, 0.2501, Array(30).fill(0.2501)))(url);
            },
          ],
          [
            /\/tokens\/[^/]+\/pools$/,
            (url) =>
              url.pathname.includes(`/tokens/${SOL}/`)
                ? (options.solPools ?? (() => ({ data: solPools })))()
                : { data: pools },
          ],
          [/\/tokens\/[^/]+$/, options.tokenRoute ?? tokenBody],
        ],
        now * 1000,
      );
    }

    it("chooses the deepest trusted pool at T and values FDV from a 30-minute TWAP", async () => {
      const api = launchApi({});
      const data = await collectSettlementData(api.client, launchRequest);
      expect(data.reference?.pool).toBe(SOL_POOL);
      expect(data.backup?.pool).toBe(USD_POOL);
      expect(data.launched).toBe(true);
      expect(data.totalSupply).toBe(1_000_000_000);
      expect(data.crossCheck).toBeNull();
      expect(data.reference?.counterToken).toBe(SOL);
      expect(data.reference?.candles[0]?.close).toBe(0.0025);
      expect(data.solUsd?.pool).toBe(SOL_USDC_ORCA);
      expect(data.twap).toMatchObject({ valid: true, minutes: 30, coverage: 1 });
      expect(data.twap?.value).toBeCloseTo(0.25, 12);
      expect(data.backupTwap?.value).toBeCloseTo(0.2501, 12);
      const decision = decide(data, now);
      expect(decision.type).toBe("resolve");
      expect(decision.type === "resolve" && decision.value).toBeCloseTo(250_000_000, 3);
    });

    it("can't value a SOL pool without SOL's own price, so it falls back to the USDC pool", async () => {
      const api = launchApi({ solPools: () => serverError });
      const data = await collectSettlementData(api.client, launchRequest);
      expect(data.solUsd).toBeNull();
      expect(data.twap).toMatchObject({ value: null, valid: false });
      expect(data.errors.some((e) => e.startsWith("SOL pools"))).toBe(true);
      // The reference TWAP is invalid: the rules retry, then use the backup pool.
      expect(decide(data, now)).toMatchObject({ type: "retry", reason: "low-coverage" });
      expect(decide(data, T + 3600)).toMatchObject({ type: "resolve", source: "backup-twap" });
    });

    it("is not launched when CoinGecko doesn't know the token", async () => {
      const api = launchApi({ tokenRoute: () => notFound });
      const data = await collectSettlementData(api.client, launchRequest);
      expect(data.launched).toBe(false);
      expect(decide(data, now)).toEqual({ type: "resolve-all-no", reason: "not-launched" });
    });

    it("ignores pools opened after T", async () => {
      const api = launchApi({ solPoolCreated: new Date((T + 60) * 1000).toISOString() });
      const data = await collectSettlementData(api.client, launchRequest);
      expect(data.launched).toBe(false);
    });

    it("never reports 'not launched' when the API is failing", async () => {
      const api = launchApi({ tokenRoute: () => serverError });
      await expect(collectSettlementData(api.client, launchRequest)).rejects.toThrow();
    });
  });
});
