import {
  type ConfirmedSignatureInfo,
  PublicKey,
  type SignaturesForAddressOptions,
} from "@solana/web3.js";
import { describe, expect, it } from "vitest";
import { oldestSignature } from "../src/adapters/chain";

const market = PublicKey.default;

/** A fake RPC holding `count` signatures, newest first, paged like getSignaturesForAddress. */
function history(count: number) {
  const all = Array.from({ length: count }, (_, i) => `sig${count - 1 - i}`);
  const calls: (string | undefined)[] = [];
  return {
    calls,
    async getSignaturesForAddress(_address: PublicKey, options?: SignaturesForAddressOptions) {
      calls.push(options?.before);
      const start = options?.before ? all.indexOf(options.before) + 1 : 0;
      return all
        .slice(start, start + (options?.limit ?? 1000))
        .map((signature) => ({ signature }) as ConfirmedSignatureInfo);
    },
  };
}

describe("oldestSignature", () => {
  it("returns the only page's last signature", async () => {
    const rpc = history(3);
    expect(await oldestSignature(rpc, market)).toBe("sig0");
    expect(rpc.calls).toEqual([undefined]);
  });

  it("pages back past full pages to the creation signature", async () => {
    const rpc = history(2_500);
    expect(await oldestSignature(rpc, market)).toBe("sig0");
    expect(rpc.calls).toEqual([undefined, "sig1500", "sig500"]);
  });

  it("keeps the last full page's end when the next page is empty", async () => {
    const rpc = history(1_000);
    expect(await oldestSignature(rpc, market)).toBe("sig0");
    expect(rpc.calls).toEqual([undefined, "sig0"]);
  });

  it("returns null for an address with no transactions", async () => {
    expect(await oldestSignature(history(0), market)).toBeNull();
  });
});
