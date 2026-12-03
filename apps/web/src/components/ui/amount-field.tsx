"use client";

import { Field } from "@base-ui/react/field";
import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

/** Money input with a unit suffix and an optional hint on the label row (e.g. the balance). */
function AmountField({
  label,
  hint,
  unit = "USDC",
  value,
  onValueChange,
  error,
  className,
}: {
  label: string;
  hint?: ReactNode;
  unit?: string;
  value: string;
  onValueChange: (value: string) => void;
  error?: string;
  className?: string;
}) {
  return (
    <Field.Root invalid={Boolean(error)} className={cn("flex flex-col gap-2", className)}>
      <div className="flex items-baseline justify-between gap-3 text-muted-foreground text-xs">
        <Field.Label>{label}</Field.Label>
        {hint ? <span>{hint}</span> : null}
      </div>
      <div className="flex h-[52px] items-center gap-2 rounded-lg border border-line-strong bg-raised px-3.5 transition-[border-color] duration-150 ease-out focus-within:border-sel-line has-[[data-invalid]]:border-danger">
        <Field.Control
          value={value}
          onValueChange={(next) => onValueChange(next.replace(/[^\d.]/g, ""))}
          inputMode="decimal"
          autoComplete="off"
          className="num min-w-0 flex-1 bg-transparent text-[22px] text-foreground outline-none placeholder:text-muted-foreground"
          placeholder="0.00"
        />
        <span className="num text-[13px] text-muted-foreground">{unit}</span>
      </div>
      {error ? <p className="m-0 text-danger text-xs">{error}</p> : null}
    </Field.Root>
  );
}

export { AmountField };
