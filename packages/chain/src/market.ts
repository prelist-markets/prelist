import type { MarketAccount } from "@pm-amm/sdk";
import { i80f48ToNumber } from "@pm-amm/sdk/math";
import { phi } from "@prelist/core";
import type { PublicKey } from "@solana/web3.js";
import type { ChainContext } from "./client";

export type Winner = "YES" | "NO" | null;

export interface MarketState {
  address: PublicKey;
  authority: PublicKey;
  yesMint: PublicKey;
  noMint: PublicKey;
  endTs: number;
  lastAccrualTs: number;
  /** I80F48 values decoded to numbers, in collateral base units. */
  lZero: number;
  reserveYes: number;
  reserveNo: number;
  initialPriceBps: number;
  resolved: boolean;
  winner: Winner;
}

/** Decodes the fields Prelist uses from a pm-AMM market account. */
export function toMarketState(address: PublicKey, account: MarketAccount): MarketState {
  return {
    address,
    authority: account.authority,
    yesMint: account.yesMint,
    noMint: account.noMint,
    endTs: account.endTs.toNumber(),
    lastAccrualTs: account.lastAccrualTs.toNumber(),
    lZero: i80f48ToNumber(account.lZero),
    reserveYes: i80f48ToNumber(account.reserveYes),
    reserveNo: i80f48ToNumber(account.reserveNo),
    initialPriceBps: account.initialPriceBps,
    resolved: account.resolved,
    winner: account.winningSide === 1 ? "YES" : account.winningSide === 2 ? "NO" : null,
  };
}

/**
 * Marginal YES price, P = Φ((reserveNo − reserveYes) / L_eff).
 * Accrual scales both reserves with L_eff at constant price, so the stored
 * reserves and L_eff at the last accrual give the current price exactly.
 */
export function marginalYesPrice(market: MarketState): number {
  if (market.resolved) return market.winner === "YES" ? 1 : 0;
  if (market.lZero <= 0)
    return market.initialPriceBps === 0 ? 0.5 : market.initialPriceBps / 10_000;
  const remaining = market.endTs - market.lastAccrualTs;
  if (remaining <= 0) throw new RangeError("market has expired; its price is set by resolution");
  const lEff = market.lZero * Math.sqrt(remaining);
  return phi((market.reserveNo - market.reserveYes) / lEff);
}

/**
 * Reads many markets in one batched RPC call. Markets not created by the
 * expected authority are rejected, so a spoofed address can't join a ladder.
 */
export async function readMarkets(
  context: ChainContext,
  addresses: readonly PublicKey[],
  expectedAuthority: PublicKey,
): Promise<(MarketState | null)[]> {
  // Anchor's fetchMultiple batches the RPC call and checks owner and discriminator.
  const accounts = await context.pmAmm.program.account.market.fetchMultiple(
    [...addresses],
    "confirmed",
  );
  return accounts.map((account, i) => {
    const address = addresses[i] as PublicKey;
    if (!account) return null;
    const state = toMarketState(address, account as unknown as MarketAccount);
    if (!state.authority.equals(expectedAuthority)) {
      throw new Error(`${address.toBase58()} was not created by the expected authority`);
    }
    return state;
  });
}
