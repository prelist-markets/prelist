import { PublicKey } from "@solana/web3.js";

export interface Network {
  cluster: "devnet";
  programId: PublicKey;
  /** Collateral the ladders settle in. */
  collateralMint: PublicKey;
  collateralDecimals: number;
}

/** pm-AMM on devnet with its test USDC. The program id is the same on mainnet. */
export const DEVNET: Network = {
  cluster: "devnet",
  programId: new PublicKey("GV1FMGHRYBjQLaghE5fnGuYCuCcpdt3GD5xEX3TwN16y"),
  collateralMint: new PublicKey("3WQ8hCqTNwjrh8WzE2XyoZoUrd1miPcwWfMkmFPUMEWZ"),
  collateralDecimals: 6,
};
