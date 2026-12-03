import type { ComponentProps } from "react";
import { cn } from "@/lib/utils";

export type Side = "yes" | "no";

/** A YES or NO label in a table, a position or a result. */
function OutcomeTag({ side, className, ...props }: ComponentProps<"span"> & { side: Side }) {
  return (
    <span
      data-side={side}
      className={cn(
        "num inline-block rounded-sm px-2 py-0.5 font-medium text-xs",
        side === "yes" ? "bg-yes-tint text-yes" : "bg-no-tint text-no",
        className,
      )}
      {...props}
    >
      {props.children ?? side.toUpperCase()}
    </span>
  );
}

/** The price button on a rung. Pressed marks the rung and side open in the trade panel. */
function OddsButton({
  side,
  pressed = false,
  className,
  ...props
}: ComponentProps<"button"> & { side: Side; pressed?: boolean }) {
  return (
    <button
      type="button"
      aria-pressed={pressed}
      data-side={side}
      className={cn(
        "num h-11 min-w-16 rounded-md border px-2.5 sm:min-w-20 sm:px-3 text-[15px] transition-[border-color,background-color] duration-150 ease-out",
        side === "yes"
          ? "bg-yes-tint text-yes hover:border-yes/50"
          : "bg-no-tint text-no hover:border-no/50",
        pressed ? (side === "yes" ? "border-yes" : "border-no") : "border-transparent",
        className,
      )}
      {...props}
    />
  );
}

/** Horizontal bar for a YES probability. Decorative: the number beside it carries the value. */
function ProbabilityBar({
  value,
  emphasis = false,
  className,
}: {
  value: number;
  emphasis?: boolean;
  className?: string;
}) {
  const width = `${Math.min(100, Math.max(0, value * 100)).toFixed(1)}%`;
  return (
    <span aria-hidden className={cn("block h-2 overflow-hidden rounded bg-track", className)}>
      <span
        className={cn("block h-full rounded bg-yes", emphasis ? "opacity-100" : "opacity-55")}
        style={{ width }}
      />
    </span>
  );
}

export { OddsButton, OutcomeTag, ProbabilityBar };
