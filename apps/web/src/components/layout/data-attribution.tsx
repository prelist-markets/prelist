import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

export const COINGECKO_API_URL = "https://www.coingecko.com/en/api";

/** Required wherever CoinGecko market data appears. */
function CoinGeckoCredit({ className }: { className?: string }) {
  return (
    <a
      href={COINGECKO_API_URL}
      target="_blank"
      rel="noopener"
      className={cn("text-inherit underline hover:text-foreground", className)}
    >
      Data by CoinGecko API
    </a>
  );
}

/** Source line under a block of market data: what it is, then the credit. */
function SourceNote({ children, className }: { children?: ReactNode; className?: string }) {
  return (
    <p className={cn("m-0 text-muted-foreground text-xs leading-relaxed", className)}>
      {children ? <>{children} </> : null}
      <CoinGeckoCredit />
    </p>
  );
}

export { CoinGeckoCredit, SourceNote };
