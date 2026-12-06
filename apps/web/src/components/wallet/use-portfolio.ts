"use client";

import { useQuery } from "@tanstack/react-query";
import { getJson } from "@/lib/api";
import type { Portfolio } from "@/lib/portfolio";
import { useWalletUi } from "./wallet-provider";

/**
 * The connected wallet's positions. Every caller shares one cached query, so the trade panel,
 * the ladder's position panel and the portfolio page cost one read per interval together.
 * TanStack Query polls at the shortest interval among mounted callers, and only while the tab
 * is visible.
 */
export function usePortfolio({ refetchMs = 15_000 }: { refetchMs?: number } = {}) {
  const wallet = useWalletUi();
  return useQuery({
    queryKey: ["portfolio", wallet.address],
    queryFn: () => getJson<Portfolio>(`/api/portfolio/${wallet.address}`),
    enabled: wallet.address !== null,
    refetchInterval: refetchMs,
  });
}
