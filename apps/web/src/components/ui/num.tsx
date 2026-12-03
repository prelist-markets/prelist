import type { ComponentProps } from "react";
import { hasSubscript, plainDecimal } from "@/lib/format";
import { cn } from "@/lib/utils";

type NumProps = Omit<ComponentProps<"span">, "children"> & {
  /** Already formatted text, from a function in lib/format. */
  children: string;
  /** Raw value, kept for copying and read out when the text uses zero-subscript. */
  value?: number | null;
};

/** Renders a formatted number in Geist Mono with tabular figures. */
function Num({ children, value, className, ...props }: NumProps) {
  const hasValue = value !== undefined && value !== null && Number.isFinite(value);
  // Screen readers can't read "0.0₄58", so they get the full decimal instead.
  const spoken =
    hasValue && hasSubscript(children)
      ? children.replace(/[\d.₀-₉]+/, plainDecimal(Math.abs(value)))
      : null;
  return (
    <span
      data-slot="num"
      data-value={hasValue ? plainDecimal(value) : undefined}
      className={cn("num", className)}
      {...props}
    >
      {spoken ? (
        <>
          <span aria-hidden>{children}</span>
          <span className="sr-only">{spoken}</span>
        </>
      ) : (
        children
      )}
    </span>
  );
}

export { Num };
