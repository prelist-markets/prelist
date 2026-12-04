import type { Metadata } from "next";
import { connection } from "next/server";
import { Suspense } from "react";
import { PageShell } from "@/components/layout/page-shell";
import { PortfolioView } from "@/components/portfolio/portfolio-view";

export const metadata: Metadata = {
  title: "Portfolio",
  description: "Your positions, results and claims on Prelist.",
};

async function Portfolio() {
  // The wallet lives in the browser; the server only supplies a clock for the countdowns.
  await connection();
  return <PortfolioView serverNow={Date.now()} />;
}

export default function PortfolioPage() {
  return (
    <PageShell>
      <section className="flex flex-col gap-2">
        <h1 className="m-0 font-semibold text-[28px] leading-tight tracking-[-0.025em] sm:text-[34px]">
          Portfolio
        </h1>
        <p className="m-0 text-muted-foreground text-sm">
          Positions are read from your wallet on Solana devnet. Winning shares pay 1 USDC each.
        </p>
      </section>
      <Suspense>
        <Portfolio />
      </Suspense>
    </PageShell>
  );
}
