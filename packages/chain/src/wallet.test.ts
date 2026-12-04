import { AccountLayout, getAssociatedTokenAddressSync, TOKEN_PROGRAM_ID } from "@solana/spl-token";
import {
  Connection,
  Keypair,
  type PublicKey,
  type TokenBalance,
  VersionedTransaction,
} from "@solana/web3.js";
import { describe, expect, it } from "vitest";
import { createChainContext } from "./client";
import { DEVNET } from "./network";
import {
  claimTransactions,
  MAX_TRANSACTION_BYTES,
  rungMints,
  tokenBalances,
  tokenChanges,
} from "./wallet";

const context = createChainContext(new Connection("http://127.0.0.1:9"), DEVNET);
const BLOCKHASH = Keypair.generate().publicKey.toBase58();

const balance = (owner: string, mint: string, amount: string, accountIndex = 0): TokenBalance => ({
  accountIndex,
  mint,
  owner,
  uiTokenAmount: { amount, decimals: 6, uiAmount: null, uiAmountString: "" },
});

describe("tokenChanges", () => {
  it("returns each mint's change for the owner and ignores other owners and unchanged mints", () => {
    const changes = tokenChanges(
      {
        preTokenBalances: [
          balance("me", "usdc", "1000000000"),
          balance("me", "same", "5"),
          balance("pool", "yes", "60000000", 3),
        ],
        postTokenBalances: [
          balance("me", "usdc", "990000000"),
          balance("me", "yes", "17569521", 1),
          balance("me", "same", "5"),
          balance("pool", "yes", "42430479", 3),
        ],
      },
      "me",
    );
    expect(Object.fromEntries(changes)).toEqual({ usdc: -10_000_000n, yes: 17_569_521n });
  });

  it("handles missing balance records", () => {
    expect(tokenChanges({ preTokenBalances: null }, "me").size).toBe(0);
  });
});

describe("claimTransactions", () => {
  const trader = Keypair.generate().publicKey;
  const payer = Keypair.generate().publicKey;
  const markets = (count: number) =>
    Array.from({ length: count }, () =>
      context.pmAmm.marketPda(Math.floor(Math.random() * 2 ** 40)),
    );

  it("derives distinct YES and NO mints per market", () => {
    const [a, b] = markets(2) as [never, never];
    expect(rungMints(context, a).yes.equals(rungMints(context, a).no)).toBe(false);
    expect(rungMints(context, a).yes.equals(rungMints(context, b).yes)).toBe(false);
  });

  it("packs every claim once into transactions under the size limit, signed by trader and payer", async () => {
    const list = markets(6);
    const encoded = await claimTransactions(context, {
      trader,
      payer,
      markets: list,
      recentBlockhash: BLOCKHASH,
    });
    expect(encoded.length).toBeGreaterThan(1);
    const claimed: string[] = [];
    for (const base64 of encoded) {
      const bytes = Buffer.from(base64, "base64");
      expect(bytes.length).toBeLessThanOrEqual(MAX_TRANSACTION_BYTES);
      const tx = VersionedTransaction.deserialize(bytes);
      const keys = tx.message.staticAccountKeys;
      expect(keys[0]?.equals(payer)).toBe(true);
      expect(tx.message.header.numRequiredSignatures).toBe(2);
      expect(keys[1]?.equals(trader)).toBe(true);
      for (const market of list)
        if (keys.some((k) => k.equals(market))) claimed.push(market.toBase58());
    }
    expect(claimed.sort()).toEqual(list.map((m) => m.toBase58()).sort());
  });

  it("fits a single claim in one transaction", async () => {
    const encoded = await claimTransactions(context, {
      trader,
      payer,
      markets: markets(1),
      recentBlockhash: BLOCKHASH,
    });
    expect(encoded).toHaveLength(1);
  });
});

describe("tokenBalances", () => {
  it("reads the owner's associated accounts in batches of 100 and skips missing or empty ones", async () => {
    const owner = Keypair.generate().publicKey;
    const mints = Array.from({ length: 150 }, () => Keypair.generate().publicKey);
    const calls: number[] = [];
    const tokenAccount = (amount: bigint) => {
      const data = Buffer.alloc(AccountLayout.span);
      AccountLayout.encode(
        {
          mint: mints[0] as PublicKey,
          owner,
          amount,
          delegateOption: 0,
          delegate: owner,
          state: 1,
          isNativeOption: 0,
          isNative: 0n,
          delegatedAmount: 0n,
          closeAuthorityOption: 0,
          closeAuthority: owner,
        },
        data,
      );
      return { data, owner: TOKEN_PROGRAM_ID, lamports: 1, executable: false };
    };
    const fake = createChainContext(
      {
        getMultipleAccountsInfo: async (addresses: PublicKey[]) => {
          calls.push(addresses.length);
          return addresses.map((address) => {
            if (address.equals(getAssociatedTokenAddressSync(mints[3] as PublicKey, owner))) {
              return tokenAccount(17_569_521n);
            }
            if (address.equals(getAssociatedTokenAddressSync(mints[120] as PublicKey, owner))) {
              return tokenAccount(5n);
            }
            if (address.equals(getAssociatedTokenAddressSync(mints[4] as PublicKey, owner))) {
              return tokenAccount(0n);
            }
            return null;
          });
        },
      } as unknown as Connection,
      DEVNET,
    );
    const balances = await tokenBalances(fake, owner, mints);
    expect(calls).toEqual([100, 50]);
    expect(Object.fromEntries(balances)).toEqual({
      [(mints[3] as PublicKey).toBase58()]: 17_569_521n,
      [(mints[120] as PublicKey).toBase58()]: 5n,
    });
  });
});
