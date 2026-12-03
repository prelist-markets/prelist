import { readPythPrice } from "@prelist/chain";
import type { Connection } from "@solana/web3.js";
import type { PythPort } from "../ports";

/** Reads Pyth's on-chain prices from Solana mainnet: free, keyless, latest price only. */
export function createPythAdapter(mainnet: Connection): PythPort {
  return { read: (feedId) => readPythPrice(mainnet, feedId) };
}
