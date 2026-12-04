import type { ReactNode } from "react";
import { WalletButton } from "@/components/wallet/wallet-button";
import { cn } from "@/lib/utils";
import { SiteFooter } from "./site-footer";
import { SiteHeader } from "./site-header";

function PageShell({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <div className="mx-auto flex w-full max-w-[1280px] flex-1 flex-col gap-8 px-4 pb-12 sm:px-8">
      <SiteHeader wallet={<WalletButton />} />
      <main className={cn("flex flex-1 flex-col gap-8", className)}>{children}</main>
      <SiteFooter />
    </div>
  );
}

export { PageShell };
