import { describe, expect, it } from "vitest";
import { loadConfig } from "../src/config";

const required = { DATABASE_URL: "postgresql://x", PRELIST_KEEPER_KEYPAIR: "keys.json" };

describe("config", () => {
  it("treats empty values copied from .env.example as unset", () => {
    const config = loadConfig({
      ...required,
      SOLANA_RPC_URL: "",
      MAINNET_RPC_URL: "",
      ADMIN_TOKEN: "",
      AUTO_LADDER_ASSETS: "",
    });
    expect(config.SOLANA_RPC_URL).toBe("https://api.devnet.solana.com");
    expect(config.ADMIN_TOKEN).toBeUndefined();
    expect(config.AUTO_CREATE).toBe(false);
    expect(config.assets).toEqual([
      expect.objectContaining({ symbol: "SOL", pythFeedId: expect.stringMatching(/^ef0d/) }),
    ]);
  });

  it("parses assets with and without a Pyth feed", () => {
    const config = loadConfig({ ...required, AUTO_LADDER_ASSETS: "JUP:JUPmint:, BONK:BONKmint" });
    expect(config.assets).toEqual([
      { symbol: "JUP", mint: "JUPmint", pythFeedId: null },
      { symbol: "BONK", mint: "BONKmint", pythFeedId: null },
    ]);
  });

  it("rejects a short admin token", () => {
    expect(() => loadConfig({ ...required, ADMIN_TOKEN: "short" })).toThrow();
  });
});
