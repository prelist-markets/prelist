"use client";

import { Toggle } from "@base-ui/react/toggle";
import { ToggleGroup } from "@base-ui/react/toggle-group";
import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

type Option<Value extends string> = { value: Value; label: ReactNode };

/** Single-choice filter or switch, e.g. Live / Settling / Settled. */
function Segmented<Value extends string>({
  options,
  value,
  onValueChange,
  label,
  className,
}: {
  options: readonly Option<Value>[];
  value: Value;
  onValueChange: (value: Value) => void;
  label: string;
  className?: string;
}) {
  return (
    <ToggleGroup
      aria-label={label}
      value={[value]}
      onValueChange={(next) => {
        // Single choice: ignore attempts to unselect the active option.
        const picked = next[0];
        if (picked) onValueChange(picked);
      }}
      className={cn("flex gap-0.5 rounded-lg border border-line bg-panel p-[3px]", className)}
    >
      {options.map((option) => (
        <Toggle
          key={option.value}
          value={option.value}
          className="h-[38px] rounded-md px-3.5 text-muted-foreground text-sm transition-[background-color,color] duration-150 ease-out hover:text-foreground data-[pressed]:bg-raised data-[pressed]:font-medium data-[pressed]:text-foreground"
        >
          {option.label}
        </Toggle>
      ))}
    </ToggleGroup>
  );
}

export { Segmented };
