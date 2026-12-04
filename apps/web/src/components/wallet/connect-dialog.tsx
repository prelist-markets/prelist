"use client";

import { Dialog } from "@base-ui/react/dialog";
import { WalletReadyState } from "@solana/wallet-adapter-base";
import { useWallet } from "@solana/wallet-adapter-react";
import { ChevronRight, X, Zap } from "lucide-react";
import { loadBurner } from "@/lib/burner";
import { shortAddress } from "@/lib/time";
import { useWalletUi } from "./wallet-provider";

const OPTION =
  "flex w-full items-center gap-3.5 rounded-lg border border-line bg-panel px-4 py-3.5 text-left transition-[border-color,background-color] duration-150 ease-out hover:border-line-strong hover:bg-raised";

export function ConnectDialog() {
  const ui = useWalletUi();
  const { wallets } = useWallet();
  const detected = wallets.filter(
    (w) =>
      w.readyState === WalletReadyState.Installed || w.readyState === WalletReadyState.Loadable,
  );
  // Read on open: the dialog only renders in the browser after a click.
  const existing = ui.dialogOpen ? loadBurner() : null;

  return (
    <Dialog.Root open={ui.dialogOpen} onOpenChange={ui.setDialogOpen}>
      <Dialog.Portal>
        <Dialog.Backdrop className="fixed inset-0 z-40 bg-background/80 transition-opacity duration-200 ease-out data-[ending-style]:opacity-0 data-[starting-style]:opacity-0" />
        <Dialog.Popup className="fixed top-1/2 left-1/2 z-50 flex w-[min(440px,calc(100vw-32px))] -translate-x-1/2 -translate-y-1/2 flex-col gap-5 rounded-xl border border-line bg-panel p-6 shadow-[0_24px_48px_-12px_rgb(0_0_0/0.12)] outline-none transition-[opacity,scale] duration-300 ease-out-expo data-[ending-style]:scale-[0.98] data-[starting-style]:scale-[0.98] data-[ending-style]:opacity-0 data-[starting-style]:opacity-0">
          <div className="flex items-start justify-between gap-4">
            <div className="flex flex-col gap-1.5">
              <Dialog.Title className="m-0 font-semibold text-lg tracking-[-0.01em]">
                Connect a wallet
              </Dialog.Title>
              <Dialog.Description className="m-0 text-muted-foreground text-sm leading-relaxed">
                Prelist runs on Solana devnet with test USDC. Network fees are covered, so you don't
                need SOL.
              </Dialog.Description>
            </div>
            <Dialog.Close
              aria-label="Close"
              className="-mt-1 -mr-2 grid size-10 shrink-0 place-items-center rounded-md text-muted-foreground hover:bg-raised hover:text-foreground"
            >
              <X className="size-[18px]" />
            </Dialog.Close>
          </div>

          <button type="button" className={OPTION} onClick={ui.connectBurner}>
            <span className="grid size-10 shrink-0 place-items-center rounded-md bg-yes-tint text-yes">
              <Zap aria-hidden className="size-[18px]" />
            </span>
            <span className="flex min-w-0 flex-1 flex-col gap-0.5">
              <span className="font-medium">
                {existing ? "Continue with your burner wallet" : "Start with a burner wallet"}
              </span>
              <span className="text-muted-foreground text-sm">
                {existing ? (
                  <>
                    <span className="num">{shortAddress(existing.publicKey.toBase58())}</span>, kept
                    in this browser
                  </>
                ) : (
                  "Created in this browser with 1,000 test USDC. Nothing to install."
                )}
              </span>
            </span>
            <ChevronRight aria-hidden className="size-4 text-muted-foreground" />
          </button>

          <div className="flex flex-col gap-2">
            <p className="m-0 text-muted-foreground text-xs">Browser wallets</p>
            {detected.length > 0 ? (
              detected.map((w) => (
                <button
                  key={w.adapter.name}
                  type="button"
                  className={OPTION}
                  onClick={() => ui.connectBrowserWallet(w.adapter.name)}
                >
                  {/* biome-ignore lint/performance/noImgElement: wallet icons are data URIs from the extension */}
                  <img src={w.adapter.icon} alt="" className="size-10 shrink-0 rounded-md" />
                  <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                    <span className="font-medium">{w.adapter.name}</span>
                    <span className="text-muted-foreground text-sm">
                      Switch it to devnet to see test balances
                    </span>
                  </span>
                  <ChevronRight aria-hidden className="size-4 text-muted-foreground" />
                </button>
              ))
            ) : (
              <p className="m-0 rounded-lg border border-line border-dashed px-4 py-3.5 text-muted-foreground text-sm leading-relaxed">
                No browser wallet found. Phantom, Solflare and Backpack work here once installed.
              </p>
            )}
          </div>

          <p className="m-0 text-muted-foreground text-xs leading-relaxed">
            A burner wallet's key lives in this browser's storage. Use it for test funds only.
          </p>
        </Dialog.Popup>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
