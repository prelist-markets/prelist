/** CoinGecko's network id for Solana mainnet. CoinGecko indexes no devnet. */
export const NETWORK = "solana";

/** CoinGecko onchain ids look like `solana_<address>`. */
export function addressFromId(id: string | undefined): string | null {
  if (!id) return null;
  const prefix = `${NETWORK}_`;
  return id.startsWith(prefix) ? id.slice(prefix.length) : null;
}
