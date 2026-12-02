import { PmAmmClient } from "@pm-amm/sdk";
import type { Connection } from "@solana/web3.js";
import type { Network } from "./network";

export interface ChainContext {
  connection: Connection;
  network: Network;
  /** Read-only pm-AMM client: decodes accounts and builds instructions, never signs. */
  pmAmm: PmAmmClient;
}

export function createChainContext(connection: Connection, network: Network): ChainContext {
  return {
    connection,
    network,
    pmAmm: PmAmmClient.readOnly(connection, network.programId, network.collateralMint, {
      commitment: "confirmed",
    }),
  };
}
