import Link from "next/link";
import { CoinGeckoCredit } from "./data-attribution";

function SiteFooter() {
  return (
    <footer className="flex flex-wrap justify-between gap-4 border-line border-t pt-5 text-muted-foreground text-sm">
      <p className="m-0">
        Settled from on-chain pool data. <CoinGeckoCredit />. Markets on the PREDICT pm-AMM.
      </p>
      <nav aria-label="Footer" className="flex gap-4">
        <Link href="/rules" className="text-inherit hover:text-foreground">
          Rules
        </Link>
        <a
          href="https://github.com/prelist-markets/prelist"
          className="text-inherit hover:text-foreground"
        >
          GitHub
        </a>
        <a href="https://x.com/prelist_markets" className="text-inherit hover:text-foreground">
          X
        </a>
      </nav>
    </footer>
  );
}

export { SiteFooter };
