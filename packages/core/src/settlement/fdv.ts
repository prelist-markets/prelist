/** Total supply in whole tokens from the raw on-chain amount and mint decimals. */
export function wholeTokenSupply(rawSupply: bigint, decimals: number): number {
  if (rawSupply < 0n) throw new RangeError("supply must be non-negative");
  if (!Number.isInteger(decimals) || decimals < 0 || decimals > 255) {
    throw new RangeError(`invalid decimals ${decimals}`);
  }
  const scale = 10n ** BigInt(decimals);
  const whole = rawSupply / scale;
  const fraction = rawSupply % scale;
  return Number(whole) + Number(fraction) / Number(scale);
}

/** FDV = price × total supply in whole tokens (market rules 4.2). */
export function fullyDilutedValue(priceUsd: number, totalSupply: number): number {
  if (!(priceUsd >= 0) || !Number.isFinite(priceUsd)) throw new RangeError("invalid price");
  if (!(totalSupply >= 0) || !Number.isFinite(totalSupply)) throw new RangeError("invalid supply");
  return priceUsd * totalSupply;
}
