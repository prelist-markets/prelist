import Link from "next/link";
import { type ReactNode, Suspense } from "react";
import { Logo } from "@/components/brand/logo";
import { MainNav, NavLinks } from "./main-nav";
import { ThemeToggle } from "./theme-toggle";

/** `wallet` is the connect button or the connected balance, supplied by the wallet layer. */
function SiteHeader({ wallet }: { wallet?: ReactNode }) {
  return (
    <header className="flex flex-wrap items-center justify-between gap-4 border-line border-b py-4">
      <div className="flex min-w-0 flex-wrap items-center gap-x-7 gap-y-3">
        <Link href="/" aria-label="Prelist home" className="text-foreground no-underline">
          <Logo />
        </Link>
        <Suspense fallback={<NavLinks pathname={null} />}>
          <MainNav />
        </Suspense>
      </div>
      <div className="flex items-center gap-2">
        <span className="whitespace-nowrap rounded-full border border-line px-2.5 py-1.5 text-muted-foreground text-xs">
          Devnet<span className="hidden sm:inline"> · test USDC</span>
        </span>
        <ThemeToggle />
        {wallet}
      </div>
    </header>
  );
}

export { SiteHeader };
