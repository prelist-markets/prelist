"use client";

import { Check, Copy } from "lucide-react";
import { useState } from "react";
import { Button, buttonVariants } from "@/components/ui/button";
import { cn } from "@/lib/utils";

function CopyRow({ label, value }: { label: string; value: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="flex flex-col gap-1.5">
      <span className="text-muted-foreground text-xs">{label}</span>
      <div className="flex items-center gap-2 rounded-md border border-line bg-panel py-1 pr-1 pl-3">
        <span className="num min-w-0 flex-1 truncate text-sm" title={value}>
          {value}
        </span>
        <Button
          variant="ghost"
          size="sm"
          aria-label={`Copy ${label.toLowerCase()}`}
          onClick={() => {
            void navigator.clipboard?.writeText(value).then(() => {
              setCopied(true);
              setTimeout(() => setCopied(false), 1_500);
            });
          }}
        >
          {copied ? <Check aria-hidden className="text-yes" /> : <Copy aria-hidden />}
          <span aria-live="polite">{copied ? "Copied" : "Copy"}</span>
        </Button>
      </div>
    </div>
  );
}

/** What to share: the page link (which unfurls into the blink) and the raw Action URL. */
export function ShareLinks({
  pageUrl,
  actionUrl,
  question,
}: {
  pageUrl: string;
  actionUrl: string;
  question: string;
}) {
  const post = new URL("https://x.com/intent/post");
  post.searchParams.set("text", `${question} Trade it on @prelist_markets:`);
  post.searchParams.set("url", pageUrl);
  return (
    <div className="flex flex-col gap-5">
      <CopyRow label="Ladder link" value={pageUrl} />
      <CopyRow label="Action URL" value={`solana-action:${actionUrl}`} />
      <a
        href={post.toString()}
        target="_blank"
        rel="noopener"
        className={cn(
          buttonVariants({ variant: "secondary", size: "md" }),
          "self-start no-underline",
        )}
      >
        Post on X
      </a>
      <ul className="m-0 flex list-none flex-col gap-2 p-0 text-muted-foreground text-sm leading-relaxed">
        <li>
          The ladder link carries the blink: our <span className="num">actions.json</span> maps it
          to this Action.
        </li>
        <li>Signs with the wallet you connect here. Phantom works in Testnet Mode.</li>
        <li>X shows blinks only for registered Actions; this one runs on devnet.</li>
      </ul>
    </div>
  );
}
