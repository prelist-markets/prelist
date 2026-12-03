import type { ComponentProps } from "react";
import { cn } from "@/lib/utils";

/** The one surface container. Borders, not shadows, separate surfaces in Signal. */
function Panel({ className, ...props }: ComponentProps<"section">) {
  return (
    <section
      data-slot="panel"
      className={cn("rounded-xl border border-line bg-panel", className)}
      {...props}
    />
  );
}

function PanelHeader({ className, ...props }: ComponentProps<"div">) {
  return (
    <div
      data-slot="panel-header"
      className={cn(
        "flex flex-wrap items-baseline justify-between gap-2 border-line border-b px-5 py-3",
        className,
      )}
      {...props}
    />
  );
}

export { Panel, PanelHeader };
