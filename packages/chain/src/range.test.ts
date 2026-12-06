import type { BorshInstructionCoder } from "@anchor-lang/core";
import { ComputeBudgetProgram, Connection, Keypair, VersionedTransaction } from "@solana/web3.js";
import { describe, expect, it } from "vitest";
import { createChainContext } from "./client";
import { DEVNET } from "./network";
import { rangeInstructions, splitRangeAmount } from "./range";
import { unsignedTransaction } from "./transaction";

// Unreachable endpoint: instructions are built offline.
const context = createChainContext(new Connection("http://127.0.0.1:9"), DEVNET);
const coder = context.pmAmm.program.coder.instruction as BorshInstructionCoder;
const authority = Keypair.generate().publicKey;

/** A rung leg shaped like a real market: its mints are the market's own PDAs. */
function leg(amountIn: bigint) {
  const market = Keypair.generate().publicKey;
  return {
    market,
    marketAuthority: authority,
    yesMint: context.pmAmm.yesMint(market),
    noMint: context.pmAmm.noMint(market),
    amountIn,
    minOutput: 1n,
  };
}

describe("rangeInstructions", () => {
  it("buys YES on the lower rung and NO on the upper one in one transaction", async () => {
    const trader = Keypair.generate().publicKey;
    const payer = Keypair.generate().publicKey;
    const lower = leg(3_000_000n);
    const upper = leg(7_000_000n);
    const ixs = await rangeInstructions(context, { trader, payer, lower, upper });

    const budgets = ixs.filter((ix) => ix.programId.equals(ComputeBudgetProgram.programId));
    expect(budgets).toHaveLength(1);
    const swaps = ixs
      .filter((ix) => ix.programId.equals(DEVNET.programId))
      .map((ix) => ({ ix, decoded: coder.decode(Buffer.from(ix.data)) }));
    expect(swaps).toHaveLength(2);
    const [first, second] = swaps;
    expect(first?.ix.keys.some((k) => k.pubkey.equals(lower.market))).toBe(true);
    expect(second?.ix.keys.some((k) => k.pubkey.equals(upper.market))).toBe(true);
    expect(JSON.stringify(first?.decoded?.data)).toMatch(/usdcToYes/i);
    expect(JSON.stringify(second?.decoded?.data)).toMatch(/usdcToNo/i);

    // Collateral, DAO and creator fee accounts are created once; each rung adds YES and NO.
    const creates = ixs.length - budgets.length - swaps.length;
    expect(creates).toBe(3 + 2 * 2);
  });

  it("fits in one transaction", async () => {
    const trader = Keypair.generate().publicKey;
    const payer = Keypair.generate().publicKey;
    const ixs = await rangeInstructions(context, {
      trader,
      payer,
      lower: leg(1_000_000n),
      upper: leg(1_000_000n),
    });
    const tx = unsignedTransaction(payer, ixs, Keypair.generate().publicKey.toBase58());
    const bytes = VersionedTransaction.deserialize(Buffer.from(tx, "base64")).serialize().length;
    expect(bytes).toBeLessThanOrEqual(1_232);
  });

  it("refuses the same rung twice", async () => {
    const trader = Keypair.generate().publicKey;
    const lower = leg(1_000_000n);
    await expect(
      rangeInstructions(context, { trader, lower, upper: { ...lower } }),
    ).rejects.toThrow(RangeError);
  });
});

describe("splitRangeAmount", () => {
  it("splits in proportion to the leg prices so both buy about the same shares", () => {
    const { lower, upper } = splitRangeAmount(10_000_000n, 0.71, 0.45);
    expect(lower + upper).toBe(10_000_000n);
    // Shares per leg: amount / price, equal within rounding.
    const ratio = Number(lower) / 0.71 / (Number(upper) / 0.45);
    expect(Math.abs(ratio - 1)).toBeLessThan(1e-5);
  });

  it("never loses a unit to rounding", () => {
    const { lower, upper } = splitRangeAmount(1_000_001n, 0.333333, 0.666667);
    expect(lower + upper).toBe(1_000_001n);
  });

  it("rejects empty amounts and missing prices", () => {
    expect(() => splitRangeAmount(0n, 0.5, 0.5)).toThrow(RangeError);
    expect(() => splitRangeAmount(1n, 0, 0.5)).toThrow(RangeError);
  });
});
