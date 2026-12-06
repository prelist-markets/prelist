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
      <CopyRow label="Share this link" value={pageUrl} />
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
      <p className="m-0 max-w-[46ch] text-muted-foreground text-sm leading-relaxed">
        Shared anywhere, it shows a preview of the live odds. Wallets and extensions that support
        Solana Actions turn the same link into this card.
      </p>
      <details className="group text-sm">
        <summary className="cursor-pointer list-none text-muted-foreground hover:text-foreground [&::-webkit-details-marker]:hidden">
          For developers
        </summary>
        <div className="mt-3 flex flex-col gap-3">
          <CopyRow label="Action URL" value={`solana-action:${actionUrl}`} />
          <p className="m-0 text-muted-foreground leading-relaxed">
            The raw Action behind the link. Blink clients find it through our{" "}
            <span className="num">actions.json</span>, so you only need it to call the Action
            directly.
          </p>
        </div>
      </details>
    </div>
  );
}
