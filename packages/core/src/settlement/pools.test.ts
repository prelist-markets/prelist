import { describe, expect, it } from "vitest";
import { RULES } from "../rules";
import { backupPool, counterToken, isTrustedPool, referencePool } from "./pools";

const TOKEN = "Token111";
const [USDC, USDT] = RULES.trustedQuotes.usd;
const SOL = RULES.trustedQuotes.sol;
const pool = (address: string, base: string, quote: string, liquidityUsd: number | null) => ({
  address,
  baseToken: base,
  quoteToken: quote,
  liquidityUsd,
});

describe("trusted pools", () => {
  it("trusts USD stablecoin pairs on either side", () => {
    expect(isTrustedPool(pool("a", TOKEN, USDC as string, 1), TOKEN, "price")).toBe(true);
    expect(isTrustedPool(pool("a", USDT as string, TOKEN, 1), TOKEN, "price")).toBe(true);
  });

  it("trusts SOL pairs for launch ladders only", () => {
    expect(isTrustedPool(pool("a", TOKEN, SOL, 1), TOKEN, "launch")).toBe(true);
    expect(isTrustedPool(pool("a", TOKEN, SOL, 1), TOKEN, "price")).toBe(false);
  });

  it("rejects pools without the token or against an unknown token", () => {
    expect(isTrustedPool(pool("a", "Other", USDC as string, 1), TOKEN, "price")).toBe(false);
    expect(isTrustedPool(pool("a", TOKEN, "Fake", 1), TOKEN, "launch")).toBe(false);
  });

  it("ignores an untrusted pool reporting the most liquidity (edge case 13)", () => {
    const pools = [
      pool("spoof", TOKEN, "Fake", 2_100_000_000),
      pool("usd", TOKEN, USDC as string, 17_000_000),
      pool("sol", TOKEN, SOL, 30_000_000),
    ];
    expect(referencePool(pools, TOKEN, "price")?.address).toBe("usd");
    expect(referencePool(pools, TOKEN, "launch")?.address).toBe("sol");
    expect(referencePool([pools[0] as (typeof pools)[0]], TOKEN, "launch")).toBeNull();
  });

  it("picks the deepest other trusted pool with enough liquidity as backup", () => {
    const pools = [
      pool("ref", TOKEN, USDC as string, 17_000_000),
      pool("small", TOKEN, USDT as string, 49_999),
      pool("unknown", TOKEN, USDT as string, null),
      pool("second", TOKEN, USDT as string, 2_000_000),
      pool("third", USDC as string, TOKEN, 1_000_000),
    ];
    expect(backupPool(pools, TOKEN, "price", "ref")?.address).toBe("second");
    expect(backupPool(pools.slice(0, 3), TOKEN, "price", "ref")).toBeNull();
    expect(
      backupPool([pool("ok", TOKEN, USDC as string, 50_000)], TOKEN, "price", "ref")?.address,
    ).toBe("ok");
  });
});

describe("counterToken", () => {
  it("returns the other side of the pool, whichever side the token is on", () => {
    expect(counterToken(pool("a", TOKEN, USDC as string, 1), TOKEN)).toBe(USDC);
    expect(counterToken(pool("a", SOL, TOKEN, 1), TOKEN)).toBe(SOL);
  });

  it("is null when the pool doesn't hold the token", () => {
    expect(counterToken(pool("a", SOL, USDC as string, 1), TOKEN)).toBeNull();
  });
});
