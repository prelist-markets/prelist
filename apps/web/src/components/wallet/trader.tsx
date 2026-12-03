"use client";

import { createContext, type ReactNode, useContext } from "react";
import { Button } from "@/components/ui/button";

/**
 * What trading needs from a wallet: an address, and a way to sign and send a prepared
 * transaction. The wallet layer (burner wallet and wallet adapter) provides it.
 */
export interface Trader {
  publicKey: string;
  /** Signs the unsigned base64 transaction, sends it and resolves with the confirmed signature. */
  signAndSend(
    transaction: string,
    blockhash: { blockhash: string; lastValidBlockHeight: number },
  ): Promise<string>;
}

const TraderContext = createContext<Trader | null>(null);

export function TraderProvider({
  trader,
  children,
}: {
  trader: Trader | null;
  children: ReactNode;
}) {
  return <TraderContext value={trader}>{children}</TraderContext>;
}

export function useTrader(): Trader | null {
  return useContext(TraderContext);
}

export function WalletButton() {
  const trader = useTrader();
  if (trader) {
    return (
      <Button className="num">
        {trader.publicKey.slice(0, 4)}…{trader.publicKey.slice(-4)}
      </Button>
    );
  }
  return <Button disabled>Connect wallet</Button>;
}
