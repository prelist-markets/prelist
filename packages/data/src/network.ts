/** CoinGecko's network id for Solana mainnet. CoinGecko indexes no devnet. */
export const NETWORK = "solana";

/** USD stablecoin mints on Solana mainnet; a pool quoted in one of these is "USD-quoted". */
export const USD_STABLECOIN_MINTS: ReadonlySet<string> = new Set([
  "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v", // USDC
  "Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB", // USDT
]);

/** Wrapped SOL; launch tokens usually pair with it before any stablecoin pool exists. */
export const WRAPPED_SOL_MINT = "So11111111111111111111111111111111111111112";

/** CoinGecko onchain ids look like `solana_<address>`. */
export function addressFromId(id: string | undefined): string | null {
  if (!id) return null;
  const prefix = `${NETWORK}_`;
  return id.startsWith(prefix) ? id.slice(prefix.length) : null;
}
