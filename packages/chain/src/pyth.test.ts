import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { rungMarketId } from "./instructions";
import { decodePythPriceUpdate, pythPriceAccount } from "./pyth";

const SOL_USD = "ef0d8b6fda2ceba41da15d4095d1da392a0d2f8ed0c6c7bc0f4cfac8c280b56d";
// Recorded from Solana mainnet on 3 Dec 2026.
const fixture = JSON.parse(
  readFileSync(new URL("../test-fixtures/pyth-sol-usd.json", import.meta.url), "utf8"),
) as { account: string; dataBase64: string; decoded: Record<string, unknown> };

describe("Pyth on-chain prices", () => {
  it("derives the sponsored SOL/USD account", () => {
    expect(pythPriceAccount(SOL_USD).toBase58()).toBe(
      "7UVimffxr9ow1uXYxsr4LHAcV58mLzhmwaeKvJ1pjLiE",
    );
    expect(pythPriceAccount(`0x${SOL_USD.toUpperCase()}`).toBase58()).toBe(fixture.account);
  });

  it("rejects malformed feed ids", () => {
    expect(() => pythPriceAccount("abc")).toThrow(RangeError);
  });

  it("decodes a recorded price update", () => {
    const decoded = decodePythPriceUpdate(
      fixture.account,
      Buffer.from(fixture.dataBase64, "base64"),
    );
    expect(decoded).toEqual(fixture.decoded);
    expect(decoded.feedId).toBe(SOL_USD);
    expect(decoded.verification).toBe("full");
    expect(decoded.priceUsd).toBeGreaterThan(1);
    expect(decoded.confUsd / decoded.priceUsd).toBeLessThan(0.01);
  });
});

describe("rungMarketId", () => {
  it("is deterministic per ladder and rung, and fits in 48 bits", () => {
    const a = rungMarketId("ladder-1", 0);
    expect(rungMarketId("ladder-1", 0)).toBe(a);
    expect(rungMarketId("ladder-1", 1)).not.toBe(a);
    expect(rungMarketId("ladder-2", 0)).not.toBe(a);
    for (let i = 0; i < 50; i++) {
      const id = rungMarketId(`ladder-${i}`, i);
      expect(Number.isSafeInteger(id) && id >= 0 && id < 2 ** 48).toBe(true);
    }
  });
});
