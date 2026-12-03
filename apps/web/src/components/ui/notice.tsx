import { CircleAlert } from "lucide-react";
import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

/** Inline error with its recovery. Errors are the only use of the danger colour. */
function Notice({
  title,
  children,
  className,
}: {
  title: ReactNode;
  children?: ReactNode;
  className?: string;
}) {
  return (
    <div
      role="alert"
      className={cn("flex gap-3 rounded-lg bg-danger-tint p-3.5 text-sm leading-snug", className)}
    >
      <CircleAlert aria-hidden className="mt-px size-[18px] shrink-0 text-danger" />
      <div className="flex flex-col gap-1">
        <p className="m-0 font-semibold">{title}</p>
        {children ? <div className="text-muted-foreground">{children}</div> : null}
      </div>
    </div>
  );
}

function Skeleton({ className }: { className?: string }) {
  return <span aria-hidden className={cn("block animate-pulse rounded-md bg-raised", className)} />;
}

export { Notice, Skeleton };
