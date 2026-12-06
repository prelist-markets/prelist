"use client";

import "@dialectlabs/blinks/index.css";
import {
  Blink,
  type BlinkAdapter,
  BlinkInstance,
  type StylePreset,
  setProxyUrl,
} from "@dialectlabs/blinks";
import { VersionedTransaction } from "@solana/web3.js";
import { useEffect, useMemo, useRef, useState } from "react";
import { Notice, Skeleton } from "@/components/ui/notice";
import { useTrader } from "@/components/wallet/trader";
import { useWalletUi } from "@/components/wallet/wallet-provider";
import { fromBase64 } from "@/lib/base64";

/** Solana devnet's CAIP-2 id; our Actions answer with it in X-Blockchain-Ids. */
const DEVNET_CHAIN_ID = "solana:EtWTRABZaYq6iMfeYKouRu166VU2xqa1";

// Dialect's proxy no longer resolves, and our Actions already send open CORS headers.
// An empty URL turns the proxy off (blinks-core treats any falsy value as "none").
setProxyUrl("");

/** Follows the site's theme class so the card matches the page. */
function useStylePreset(): StylePreset {
  const [preset, setPreset] = useState<StylePreset>("x-dark");
  useEffect(() => {
    const root = document.documentElement;
    const read = () => setPreset(root.classList.contains("dark") ? "x-dark" : "x-light");
    read();
    const observer = new MutationObserver(read);
    observer.observe(root, { attributes: true, attributeFilter: ["class"] });
    return () => observer.disconnect();
  }, []);
  return preset;
}

/**
 * Renders a ladder's Action with Dialect's open-source blink client, the same parser and
 * form a blink-aware feed uses, and signs with whatever wallet is connected on Prelist.
 */
export function BlinkPreview({ apiUrl }: { apiUrl: string }) {
  const trader = useTrader();
  const wallet = useWalletUi();
  const stylePreset = useStylePreset();
  const [blink, setBlink] = useState<BlinkInstance | null>(null);
  const [failed, setFailed] = useState(false);

  // The adapter is created once; refs keep it pointed at the current wallet.
  const traderRef = useRef(trader);
  traderRef.current = trader;
  const walletRef = useRef(wallet);
  walletRef.current = wallet;

  useEffect(() => {
    let ignore = false;
    BlinkInstance.fetch(apiUrl)
      .then((loaded) => {
        if (!ignore) setBlink(loaded);
      })
      .catch((error) => {
        console.error("blink fetch failed", error);
        if (!ignore) setFailed(true);
      });
    return () => {
      ignore = true;
    };
  }, [apiUrl]);

  const adapter = useMemo<BlinkAdapter>(
    () => ({
      metadata: { supportedBlockchainIds: [DEVNET_CHAIN_ID] },
      async connect() {
        const current = traderRef.current;
        if (current) return current.publicKey;
        walletRef.current.setDialogOpen(true);
        return null;
      },
      async signTransaction(transaction) {
        const current = traderRef.current;
        if (!current) return { error: "Connect a wallet first." };
        try {
          const { recentBlockhash } = VersionedTransaction.deserialize(
            fromBase64(transaction),
          ).message;
          const signature = await current.signAndSend(transaction, { blockhash: recentBlockhash });
          walletRef.current.refreshBalance();
          return { signature };
        } catch (error) {
          return { error: error instanceof Error ? error.message : "Signing failed." };
        }
      },
      // The server confirms before signAndSend resolves.
      async confirmTransaction() {},
      async signMessage() {
        return { error: "Prelist blinks don't ask for message signatures." };
      },
    }),
    [],
  );

  if (failed) {
    return (
      <Notice title="This blink couldn't load.">
        Its Action didn't answer. Refresh to try again.
      </Notice>
    );
  }
  if (!blink) return <Skeleton className="h-[560px] w-full rounded-2xl" />;
  return (
    <Blink
      blink={blink}
      adapter={adapter}
      stylePreset={stylePreset}
      // Dialect's trust registry is offline, so every blink reads as unverified; this one is ours.
      securityLevel="all"
      websiteText={new URL(apiUrl).host}
    />
  );
}
