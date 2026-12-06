"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { cn } from "@/lib/utils";

const LINKS = [
  { href: "/ladders", label: "Ladders" },
  { href: "/portfolio", label: "Portfolio" },
  { href: "/evidence", label: "Evidence" },
  { href: "/replay", label: "Replays" },
  { href: "/rules", label: "Rules" },
] as const;

function isActive(pathname: string, href: string) {
  if (href === "/ladders") return pathname === "/ladders" || pathname.startsWith("/l/");
  return pathname === href || pathname.startsWith(`${href}/`);
}

/** Static links; also the prerendered fallback while the current path streams in. */
export function NavLinks({ pathname }: { pathname: string | null }) {
  return (
    // One row that scrolls sideways on narrow phones instead of wrapping a link onto its own line.
    <nav
      aria-label="Main"
      className="flex w-full min-w-0 gap-0.5 overflow-x-auto [scrollbar-width:none] sm:w-auto"
    >
      {LINKS.map(({ href, label }) => {
        const active = pathname !== null && isActive(pathname, href);
        return (
          <Link
            key={href}
            href={href}
            aria-current={active ? "page" : undefined}
            className={cn(
              "shrink-0 whitespace-nowrap rounded-md px-3 py-2.5 text-sm no-underline transition-[background-color,color] duration-150 ease-out",
              active
                ? "bg-raised font-medium text-foreground"
                : "text-muted-foreground hover:text-foreground",
            )}
          >
            {label}
          </Link>
        );
      })}
    </nav>
  );
}

export function MainNav() {
  return <NavLinks pathname={usePathname()} />;
}
