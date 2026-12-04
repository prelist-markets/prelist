"use client";

import { Menu } from "@base-ui/react/menu";
import { ChevronDown } from "lucide-react";
import { useState } from "react";
import { Button, buttonVariants } from "@/components/ui/button";
import { formatShares } from "@/lib/format";
import { explorerAddress, shortAddress } from "@/lib/time";
import { cn } from "@/lib/utils";
import { useWalletUi } from "./wallet-provider";

const ITEM =
  "flex h-10 cursor-pointer select-none items-center rounded-md px-3 text-sm outline-none data-[highlighted]:bg-raised";

export function WalletButton() {
  const ui = useWalletUi();
  const [copied, setCopied] = useState(false);

  if (!ui.address) {
    return (
      <Button onClick={() => ui.setDialogOpen(true)} disabled={ui.connecting}>
        {ui.connecting ? "Connecting…" : "Connect wallet"}
      </Button>
    );
  }

  const address = ui.address;
  return (
    <Menu.Root>
      <Menu.Trigger className={cn(buttonVariants(), "gap-2 px-3.5")}>
        <span className="num">
          {ui.balance === null ? "--" : formatShares(ui.balance)}{" "}
          <span className="text-muted-foreground">USDC</span>
        </span>
        <span aria-hidden className="h-4 w-px bg-line-strong" />
        <span className="num text-muted-foreground">{shortAddress(address)}</span>
        <ChevronDown aria-hidden className="size-4 text-muted-foreground" />
      </Menu.Trigger>
      <Menu.Portal>
        <Menu.Positioner sideOffset={6} align="end" className="z-50">
          <Menu.Popup className="flex min-w-60 flex-col gap-0.5 rounded-lg border border-line bg-panel p-1.5 shadow-[0_12px_32px_-8px_rgb(0_0_0/0.16)] outline-none transition-[opacity,scale] duration-200 ease-out-expo data-[ending-style]:scale-[0.98] data-[starting-style]:scale-[0.98] data-[ending-style]:opacity-0 data-[starting-style]:opacity-0">
            <div className="flex flex-col gap-0.5 px-3 pt-2 pb-2.5">
              <span className="text-muted-foreground text-xs">{ui.label} · devnet</span>
              <span className="num break-all text-xs">{address}</span>
            </div>
            <Menu.Item
              className={ITEM}
              closeOnClick={false}
              onClick={() => {
                void navigator.clipboard?.writeText(address).then(() => {
                  setCopied(true);
                  setTimeout(() => setCopied(false), 1_500);
                });
              }}
            >
              {copied ? "Copied" : "Copy address"}
            </Menu.Item>
            <Menu.Item
              className={ITEM}
              disabled={ui.faucetPending}
              onClick={() => void ui.requestTestUsdc()}
            >
              {ui.faucetPending ? "Requesting test USDC…" : "Get 1,000 test USDC"}
            </Menu.Item>
            <Menu.LinkItem
              className={ITEM}
              href={explorerAddress(address)}
              target="_blank"
              rel="noopener"
            >
              View on Solana Explorer
            </Menu.LinkItem>
            <div aria-hidden className="my-1 h-px bg-line" />
            <Menu.Item className={ITEM} onClick={ui.disconnect}>
              Disconnect
            </Menu.Item>
            {ui.mode === "burner" ? (
              <Menu.Item className={cn(ITEM, "text-danger")} onClick={ui.forgetBurnerWallet}>
                Delete burner wallet
              </Menu.Item>
            ) : null}
          </Menu.Popup>
        </Menu.Positioner>
      </Menu.Portal>
    </Menu.Root>
  );
}
