import type { ComponentProps, ReactNode } from "react";
import { cn } from "@/lib/utils";

/** A row of labelled figures, e.g. spot, time left and median on a ladder. */
function StatList({ className, ...props }: ComponentProps<"dl">) {
  return <dl className={cn("m-0 flex flex-wrap gap-x-10 gap-y-3", className)} {...props} />;
}

function Stat({
  label,
  children,
  className,
}: {
  label: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  return (
    <div className={cn("flex flex-col gap-1", className)}>
      <dt className="text-muted-foreground text-xs">{label}</dt>
      <dd className="num m-0 text-[22px] leading-tight">{children}</dd>
    </div>
  );
}

/** Label and value on one line, used in trade quotes and receipts. */
function Row({
  label,
  children,
  className,
}: {
  label: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  return (
    <div className={cn("flex items-baseline justify-between gap-3", className)}>
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="num m-0 text-right">{children}</dd>
    </div>
  );
}

export { Row, Stat, StatList };
