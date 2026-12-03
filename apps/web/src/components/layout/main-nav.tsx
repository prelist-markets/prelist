"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { cn } from "@/lib/utils";

const LINKS = [
  { href: "/", label: "Ladders" },
  { href: "/portfolio", label: "Portfolio" },
  { href: "/evidence", label: "Evidence" },
  { href: "/rules", label: "Rules" },
] as const;

function isActive(pathname: string, href: string) {
  if (href === "/") return pathname === "/" || pathname.startsWith("/l/");
  return pathname === href || pathname.startsWith(`${href}/`);
}

/** Static links; also the prerendered fallback while the current path streams in. */
export function NavLinks({ pathname }: { pathname: string | null }) {
  return (
    <nav aria-label="Main" className="flex flex-wrap gap-0.5">
      {LINKS.map(({ href, label }) => {
        const active = pathname !== null && isActive(pathname, href);
        return (
          <Link
            key={href}
            href={href}
            aria-current={active ? "page" : undefined}
            className={cn(
              "rounded-md px-3 py-2.5 text-sm no-underline transition-[background-color,color] duration-150 ease-out",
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
