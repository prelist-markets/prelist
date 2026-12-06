import Link from "next/link";
import type { LadderView } from "@/lib/ladder";
import { explorerAddress, formatUtcClock, shortAddress } from "@/lib/time";

function Rule({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-1.5">
      <h3 className="m-0 font-semibold text-sm">{title}</h3>
      <p className="m-0 text-muted-foreground text-sm leading-relaxed">{children}</p>
    </div>
  );
}

/** The rules as fixed when the ladder opened (docs/market-rules.md, sections 3 and 4). */
export function LadderRules({ ladder }: { ladder: LadderView }) {
  const close = formatUtcClock(ladder.settleTime);
  const pool = ladder.referencePool;
  return (
    <section aria-labelledby="rules-h" className="flex flex-col gap-4">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 id="rules-h" className="m-0 font-semibold text-base">
          How this ladder settles
        </h2>
        <span className="text-muted-foreground text-xs">
          Rules version <span className="num">{ladder.ruleVersion}</span>, fixed when the ladder
          opened
        </span>
      </div>
      <div className="grid grid-cols-[repeat(auto-fit,minmax(min(260px,100%),1fr))] gap-6">
        {ladder.kind === "price" ? (
          <Rule title="Settlement value">
            The average of the five 1-minute closes on the reference pool{" "}
            {pool ? (
              <a
                href={`https://www.geckoterminal.com/solana/pools/${pool}`}
                className="num text-inherit"
              >
                {shortAddress(pool)}
              </a>
            ) : null}{" "}
            in the five minutes before {close}.
          </Rule>
        ) : (
          <Rule title="Settlement value">
            Fully diluted value: the average price over the 30 minutes before {close}, times the
            total supply. If the token hasn't launched by then, every rung settles No.
          </Rule>
        )}
        {ladder.kind === "price" ? (
          <Rule title="Cross-check">
            {ladder.hasPythFeed
              ? `Compared with Pyth's ${ladder.assetSymbol}/USD feed over the same minutes.`
              : "Compared with the next-deepest trusted pool over the same minutes."}{" "}
            A gap above 0.5% holds settlement for review.
          </Rule>
        ) : (
          <Rule title="Which pool">
            The deepest {ladder.assetSymbol} pool against USDC, USDT or SOL at {close}. Below
            $10,000 of liquidity, the next-deepest pool is used instead.
          </Rule>
        )}
        <Rule title="Evidence and payout">
          Every input, timestamp and transaction is published at settlement. Each winning share pays
          1 USDC; claim from{" "}
          <Link href="/portfolio" className="text-yes">
            Portfolio
          </Link>
          .{" "}
          <Link href="/rules" className="text-yes">
            Full rules
          </Link>
        </Rule>
      </div>
      <p className="m-0 text-muted-foreground text-xs">
        Each rung is its own pm-AMM market on Solana devnet, for example{" "}
        <a
          href={explorerAddress(ladder.rungs[0]?.market ?? "")}
          className="num text-inherit"
          target="_blank"
          rel="noopener"
        >
          {shortAddress(ladder.rungs[0]?.market ?? "")}
        </a>
        .
      </p>
    </section>
  );
}
