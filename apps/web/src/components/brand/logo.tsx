import { cn } from "@/lib/utils";

/** Three rungs, shortest on top: higher prices are less likely. */
function Mark({ className, label }: { className?: string; label?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      className={cn("size-[22px] text-yes", className)}
      role={label ? "img" : undefined}
      aria-label={label}
      aria-hidden={label ? undefined : true}
    >
      <rect x="3" y="4" width="8" height="4" rx="2" fill="currentColor" />
      <rect x="3" y="10" width="13" height="4" rx="2" fill="currentColor" />
      <rect x="3" y="16" width="18" height="4" rx="2" fill="currentColor" />
    </svg>
  );
}

function Logo({ className }: { className?: string }) {
  return (
    <span className={cn("flex items-center gap-2.5", className)}>
      <Mark />
      <span className="font-semibold text-[17px] tracking-[-0.02em]">prelist</span>
    </span>
  );
}

export { Logo, Mark };
