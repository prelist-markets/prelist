"use client";

import { formatCountdown } from "@/lib/time";
import { useNow } from "./use-now";

/** Time left until `to`, ticking each second. "Settling" once it passes. */
export function Countdown({ to, serverNow }: { to: string; serverNow: number }) {
  const now = useNow(serverNow);
  const left = new Date(to).getTime() - now;
  return <span className="num">{left > 0 ? formatCountdown(left) : "Settling"}</span>;
}
