import type { BorshInstructionCoder } from "@anchor-lang/core";
import { PROTOCOL_DAO } from "@pm-amm/sdk";
import { phi, phiInverse } from "@prelist/core";
import {
  ComputeBudgetProgram,
  Connection,
  Keypair,
  PublicKey,
  VersionedTransaction,
} from "@solana/web3.js";
import { describe, expect, it } from "vitest";
import { createChainContext } from "./client";
import { createRungInstructions, resolveRungInstructions, swapInstructions } from "./instructions";
import { type MarketState, marginalYesPrice } from "./market";
import { formatUsd, rungName } from "./names";
import { DEVNET } from "./network";
import { minimumOutput } from "./quote";
import { unsignedTransaction } from "./transaction";

// Unreachable endpoint: these tests build instructions offline and never hit the network.
const context = createChainContext(new Connection("http://127.0.0.1:9"), DEVNET);
const authority = Keypair.generate().publicKey;
// Anchor programs use the Borsh coder; its interface type omits decode.
const instructionCoder = context.pmAmm.program.coder.instruction as BorshInstructionCoder;

function marketAtPrice(price: number, lZero = 25, remaining = 3_600): MarketState {
  // Reserves on the pm-AMM curve for a given price (pm_math.rs reserves_from_price).
  const lEff = lZero * Math.sqrt(remaining);
  const u = phiInverse(price);
  const density = Math.exp((-u * u) / 2) / Math.sqrt(2 * Math.PI);
  return {
    address: PublicKey.default,
    authority,
    yesMint: PublicKey.default,
    noMint: PublicKey.default,
    endTs: 10_000 + remaining,
    lastAccrualTs: 10_000,
    lZero,
    reserveYes: lEff * (u * price + density - u),
    reserveNo: lEff * (u * price + density),
    initialPriceBps: 5_000,
    resolved: false,
    winner: null,
  };
}

describe("marginalYesPrice", () => {
  it.each([0.03, 0.25, 0.5, 0.62, 0.97])("recovers price %d from curve reserves", (price) => {
    expect(marginalYesPrice(marketAtPrice(price))).toBeCloseTo(price, 12);
  });

  it("is unchanged by accrual, which scales reserves with L_eff", () => {
    const early = marketAtPrice(0.4, 25, 7_200);
    const late = marketAtPrice(0.4, 25, 1_800);
    expect(marginalYesPrice(early)).toBeCloseTo(marginalYesPrice(late), 12);
  });

  it("uses the seed price before any liquidity", () => {
    expect(marginalYesPrice({ ...marketAtPrice(0.5), lZero: 0, initialPriceBps: 3_100 })).toBe(
      0.31,
    );
    expect(marginalYesPrice({ ...marketAtPrice(0.5), lZero: 0, initialPriceBps: 0 })).toBe(0.5);
  });

  it("is 1 or 0 once resolved", () => {
    expect(marginalYesPrice({ ...marketAtPrice(0.5), resolved: true, winner: "YES" })).toBe(1);
    expect(marginalYesPrice({ ...marketAtPrice(0.5), resolved: true, winner: "NO" })).toBe(0);
  });

  it("agrees with Φ for the stored reserve gap", () => {
    const market = marketAtPrice(0.7);
    const lEff = market.lZero * Math.sqrt(market.endTs - market.lastAccrualTs);
    expect(marginalYesPrice(market)).toBe(phi((market.reserveNo - market.reserveYes) / lEff));
  });
});

describe("rung names", () => {
  const settleTime = 1_796_400_000; // 2026-12-04 16:00 UTC

  it("puts the question first and the date last", () => {
    expect(rungName({ subject: "SOL", strikeUsd: 151, settleTime })).toBe(
      "SOL > $151 · 4 Dec 16:00 UTC",
    );
  });

  it("keeps the strike within the 32-character token name", () => {
    const name = rungName({ subject: "MAGIC FDV", strikeUsd: 500e6, settleTime });
    expect(`YES - ${name}`.slice(0, 32)).toContain("$500M");
  });

  it.each([
    [0.0025, "$0.0025"],
    [0.0000001234, "$0.0000001234"],
    [151, "$151"],
    [1500, "$1,500"],
    [149.5, "$149.5"],
    [250e6, "$250M"],
    [1.25e9, "$1.25B"],
  ])("formats %d as %s", (value, expected) => {
    expect(formatUsd(value)).toBe(expected);
  });

  it("rejects names over 64 bytes", () => {
    expect(() => rungName({ subject: "X".repeat(60), strikeUsd: 1, settleTime })).toThrow(
      RangeError,
    );
  });
});

describe("instructions", () => {
  it("creates a rung with the exact absolute end time", async () => {
    const endTs = 1_796_400_000;
    const { market, instructions } = await createRungInstructions(context, {
      authority,
      endTs,
      name: "SOL > $151 · 4 Dec 16:00 UTC",
      initialPriceBps: 4_101,
      liquidity: 100_000_000n,
    });
    const programIxs = instructions.filter((ix) => ix.programId.equals(DEVNET.programId));
    expect(programIxs).toHaveLength(2);

    const init = instructionCoder.decode(
      Buffer.from((programIxs[0] as (typeof programIxs)[number]).data),
    );
    expect(init?.name).toBe("initializeMarket");
    const args = init?.data as { endTs: { toNumber(): number }; initialPriceBps: number };
    expect(args.endTs.toNumber()).toBe(endTs);
    expect(args.initialPriceBps).toBe(4_101);
    expect(programIxs[0]?.keys.some((k) => k.pubkey.equals(market))).toBe(true);

    const deposit = instructionCoder.decode(
      Buffer.from((programIxs[1] as (typeof programIxs)[number]).data),
    );
    expect(deposit?.name).toBe("depositLiquidity");
  });

  it("rejects invalid rung input", async () => {
    const base = { authority, endTs: 1, initialPriceBps: 5_000, liquidity: 1n };
    await expect(
      createRungInstructions(context, { ...base, name: "x".repeat(65) }),
    ).rejects.toThrow(RangeError);
    await expect(
      createRungInstructions(context, { ...base, name: "ok", liquidity: 0n }),
    ).rejects.toThrow(RangeError);
  });

  it("resolves with the authority as signer", async () => {
    const market = Keypair.generate().publicKey;
    const [, ix] = await resolveRungInstructions(context, { authority, market, outcome: "YES" });
    const decoded = instructionCoder.decode(Buffer.from(ix?.data ?? []));
    expect(decoded?.name).toBe("resolveMarket");
    expect(ix?.keys.find((k) => k.isSigner)?.pubkey.equals(authority)).toBe(true);
  });

  it("creates every fee account a swap needs", async () => {
    const trader = Keypair.generate().publicKey;
    const base = {
      trader,
      market: Keypair.generate().publicKey,
      yesMint: Keypair.generate().publicKey,
      noMint: Keypair.generate().publicKey,
      direction: "usdcToYes" as const,
      amountIn: 5_000_000n,
      minOutput: 1n,
    };
    const asTrader = await swapInstructions(context, { ...base, marketAuthority: authority });
    const asCreator = await swapInstructions(context, { ...base, marketAuthority: trader });

    const budget = ComputeBudgetProgram.programId;
    const count = (ixs: typeof asTrader) =>
      ixs.filter((ix) => !ix.programId.equals(budget) && !ix.programId.equals(DEVNET.programId))
        .length;
    // Trader collateral, YES, NO and the DAO fee account, plus the creator's when it differs.
    expect(count(asTrader)).toBe(5);
    expect(count(asCreator)).toBe(4);
    expect(asTrader.some((ix) => ix.keys.some((k) => k.pubkey.equals(PROTOCOL_DAO)))).toBe(true);
  });
});

describe("sponsored swaps", () => {
  it("lets a sponsor pay for every account the swap creates", async () => {
    const trader = Keypair.generate().publicKey;
    const payer = Keypair.generate().publicKey;
    const instructions = await swapInstructions(context, {
      trader,
      payer,
      market: Keypair.generate().publicKey,
      marketAuthority: authority,
      yesMint: Keypair.generate().publicKey,
      noMint: Keypair.generate().publicKey,
      direction: "usdcToYes",
      amountIn: 1_000_000n,
      minOutput: 1n,
    });
    const creates = instructions.filter(
      (ix) =>
        !ix.programId.equals(ComputeBudgetProgram.programId) &&
        !ix.programId.equals(DEVNET.programId),
    );
    expect(creates).toHaveLength(5);
    // The associated token program takes the funding account first.
    for (const ix of creates) expect(ix.keys[0]?.pubkey.equals(payer)).toBe(true);
  });
});

describe("minimumOutput", () => {
  it("applies slippage in basis points, rounding down", () => {
    expect(minimumOutput({ output: 1_000_000n }, 100)).toBe(990_000n);
    expect(minimumOutput({ output: 999n }, 50)).toBe(994n);
    expect(minimumOutput({ output: 5n }, 0)).toBe(5n);
  });

  it("rejects invalid tolerances", () => {
    expect(() => minimumOutput({ output: 1n }, -1)).toThrow(RangeError);
    expect(() => minimumOutput({ output: 1n }, 1.5)).toThrow(RangeError);
  });
});

describe("unsignedTransaction", () => {
  it("builds a v0 transaction the trader pays for and still has to sign", async () => {
    const trader = Keypair.generate().publicKey;
    const instructions = await swapInstructions(context, {
      trader,
      market: Keypair.generate().publicKey,
      marketAuthority: authority,
      yesMint: Keypair.generate().publicKey,
      noMint: Keypair.generate().publicKey,
      direction: "usdcToNo",
      amountIn: 10_000_000n,
      minOutput: 46_420_000n,
    });
    const blockhash = Keypair.generate().publicKey.toBase58();
    const decoded = VersionedTransaction.deserialize(
      Buffer.from(unsignedTransaction(trader, instructions, blockhash), "base64"),
    );
    expect(decoded.version).toBe(0);
    expect(decoded.message.staticAccountKeys[0]?.equals(trader)).toBe(true);
    expect(decoded.message.recentBlockhash).toBe(blockhash);
    expect(decoded.message.compiledInstructions).toHaveLength(instructions.length);
    expect(decoded.signatures.every((s) => s.every((byte) => byte === 0))).toBe(true);
  });
});
