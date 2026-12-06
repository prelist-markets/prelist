import type { VersionedTransactionResponse } from "@solana/web3.js";
import { describe, expect, it } from "vitest";
import { fetchConfirmedTransaction } from "./history";

const found = { slot: 1 } as VersionedTransactionResponse;

/** A fake RPC that answers null `misses` times before it has the transaction. */
function rpc(misses: number) {
  let calls = 0;
  return {
    get calls() {
      return calls;
    },
    async getTransaction() {
      calls++;
      return calls > misses ? found : null;
    },
  };
}

describe("fetchConfirmedTransaction", () => {
  it("returns at once when the RPC has the transaction", async () => {
    const fake = rpc(0);
    expect(await fetchConfirmedTransaction(fake as never, "sig", [0, 0])).toBe(found);
    expect(fake.calls).toBe(1);
  });

  it("retries while the history index trails confirmation", async () => {
    const fake = rpc(2);
    expect(await fetchConfirmedTransaction(fake as never, "sig", [0, 0, 0])).toBe(found);
    expect(fake.calls).toBe(3);
  });

  it("gives up with null after the last retry", async () => {
    const fake = rpc(10);
    expect(await fetchConfirmedTransaction(fake as never, "sig", [0, 0])).toBeNull();
    expect(fake.calls).toBe(3);
  });
});
