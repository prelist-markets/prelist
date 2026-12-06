"use client";

import { LadderCard } from "@/components/portfolio/portfolio-view";
import { usePortfolio } from "@/components/wallet/use-portfolio";
import { useWalletUi } from "@/components/wallet/wallet-provider";
import { useNow } from "./use-now";

/** The connected wallet's positions on this ladder; nothing when it holds none. */
export function YourPosition({ ladderId, serverNow }: { ladderId: string; serverNow: number }) {
  const wallet = useWalletUi();
  const now = useNow(serverNow);
  const { data } = usePortfolio();
  const entry = data?.ladders.find((e) => e.ladder.id === ladderId);
  if (!wallet.address || !entry || entry.positions.length === 0) return null;
  return <LadderCard entry={entry} now={now} heading="Your position" />;
}
