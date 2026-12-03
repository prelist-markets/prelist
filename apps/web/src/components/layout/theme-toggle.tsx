"use client";

import { Moon, Sun } from "lucide-react";
import { Button } from "@/components/ui/button";
import { THEME_STORAGE_KEY } from "@/lib/theme";

/** Icons swap through CSS, so server and client markup match whichever theme is active. */
function ThemeToggle() {
  function toggle() {
    const root = document.documentElement;
    const dark = root.classList.toggle("dark");
    try {
      localStorage.setItem(THEME_STORAGE_KEY, dark ? "dark" : "light");
    } catch {
      // Storage can be blocked; the switch still works for this page view.
    }
  }

  return (
    <Button variant="ghost" size="icon" aria-label="Switch light or dark theme" onClick={toggle}>
      <Sun className="hidden size-[18px] dark:block" strokeWidth={1.6} />
      <Moon className="size-[18px] dark:hidden" strokeWidth={1.6} />
    </Button>
  );
}

export { ThemeToggle };
