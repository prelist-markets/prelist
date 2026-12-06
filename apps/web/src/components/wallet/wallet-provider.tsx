"use client";

import type { WalletName } from "@solana/wallet-adapter-base";
import { ConnectionProvider, useWallet, WalletProvider } from "@solana/wallet-adapter-react";
import { type Keypair, VersionedTransaction } from "@solana/web3.js";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from "react";
import { ApiFailure, getJson, postJson } from "@/lib/api";
import { fromBase64, toBase64 } from "@/lib/base64";
import { createBurner, forgetBurner, loadBurner } from "@/lib/burner";
import { ConnectDialog } from "./connect-dialog";
import { type Trader, TraderProvider } from "./trader";

const MODE_KEY = "prelist-wallet-mode";
// Only used by the mobile wallet adapter to name the cluster; trades go through our server.
const DEVNET_ENDPOINT = "https://api.devnet.solana.com";

type Mode = "burner" | "adapter" | null;

interface WalletUi {
  address: string | null;
  mode: Mode;
  /** Name of the browser wallet in use, or of the burner. */
  label: string;
  balance: number | null;
  connecting: boolean;
  dialogOpen: boolean;
  setDialogOpen: (open: boolean) => void;
  connectBurner: () => void;
  connectBrowserWallet: (name: WalletName) => void;
  disconnect: () => void;
  forgetBurnerWallet: () => void;
  requestTestUsdc: () => Promise<void>;
  faucetPending: boolean;
  faucetError: string | null;
  refreshBalance: () => void;
}

const WalletUiContext = createContext<WalletUi | null>(null);

export function useWalletUi(): WalletUi {
  const value = useContext(WalletUiContext);
  if (!value) throw new Error("useWalletUi needs WalletProviders");
  return value;
}

function readMode(): Mode {
  try {
    const mode = localStorage.getItem(MODE_KEY);
    return mode === "burner" || mode === "adapter" ? mode : null;
  } catch {
    return null;
  }
}

function writeMode(mode: Mode) {
  try {
    if (mode) localStorage.setItem(MODE_KEY, mode);
    else localStorage.removeItem(MODE_KEY);
  } catch {
    // The choice lasts for this page view only.
  }
}

/** Submits the signed transaction through the server, which sends and confirms it. */
async function submit(
  signed: VersionedTransaction,
  { blockhash, lastValidBlockHeight }: { blockhash: string; lastValidBlockHeight?: number },
): Promise<string> {
  // Fields are picked explicitly: spreading a wider object here once replaced the signed bytes.
  const { signature } = await postJson<{ signature: string }>("/api/send", {
    transaction: toBase64(signed.serialize()),
    blockhash,
    lastValidBlockHeight,
  });
  return signature;
}

function WalletState({ children }: { children: ReactNode }) {
  const adapter = useWallet();
  const queryClient = useQueryClient();
  const [mode, setMode] = useState<Mode>(null);
  const [burner, setBurner] = useState<Keypair | null>(null);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [faucetPending, setFaucetPending] = useState(false);
  const [faucetError, setFaucetError] = useState<string | null>(null);

  // Storage is browser-only: restore the last choice after hydration.
  useEffect(() => {
    const saved = readMode();
    if (saved === "burner") {
      const restored = loadBurner();
      if (restored) {
        setBurner(restored);
        setMode("burner");
      } else writeMode(null);
    } else if (saved === "adapter") {
      setMode("adapter");
    }
  }, []);

  const adapterAddress = adapter.connected ? (adapter.publicKey?.toBase58() ?? null) : null;
  const address =
    mode === "burner"
      ? (burner?.publicKey.toBase58() ?? null)
      : mode === "adapter"
        ? adapterAddress
        : null;

  const balance = useQuery({
    queryKey: ["balance", address],
    queryFn: () => getJson<{ usdc: number }>(`/api/account/${address}`),
    enabled: address !== null,
    refetchInterval: 15_000,
  });
  const refreshBalance = useCallback(
    () => void queryClient.invalidateQueries({ queryKey: ["balance"] }),
    [queryClient],
  );

  const requestTestUsdc = useCallback(
    async (wallet = address) => {
      if (!wallet) return;
      setFaucetPending(true);
      setFaucetError(null);
      try {
        await postJson("/api/faucet", { wallet });
        // The faucet confirms before replying; poll briefly in case the RPC lags.
        for (let i = 0; i < 5; i++) {
          const { usdc } = await getJson<{ usdc: number }>(`/api/account/${wallet}`);
          if (usdc > 0) break;
          await new Promise((resolve) => setTimeout(resolve, 2_000));
        }
      } catch (error) {
        setFaucetError(error instanceof ApiFailure ? error.message : "The faucet is unavailable.");
      } finally {
        setFaucetPending(false);
        refreshBalance();
      }
    },
    [address, refreshBalance],
  );

  const connectBurner = useCallback(() => {
    const existing = loadBurner();
    const keypair = existing ?? createBurner();
    if (adapter.connected) void adapter.disconnect();
    setBurner(keypair);
    setMode("burner");
    writeMode("burner");
    setDialogOpen(false);
    // A new burner starts empty: fund it right away so the first trade needs no extra step.
    if (!existing) void requestTestUsdc(keypair.publicKey.toBase58());
  }, [adapter, requestTestUsdc]);

  const connectBrowserWallet = useCallback(
    (name: WalletName) => {
      adapter.select(name);
      setMode("adapter");
      writeMode("adapter");
      setDialogOpen(false);
    },
    [adapter],
  );

  const disconnect = useCallback(() => {
    if (mode === "adapter") void adapter.disconnect();
    setMode(null);
    writeMode(null);
  }, [adapter, mode]);

  const forgetBurnerWallet = useCallback(() => {
    forgetBurner();
    setBurner(null);
    if (mode === "burner") {
      setMode(null);
      writeMode(null);
    }
  }, [mode]);

  const trader = useMemo<Trader | null>(() => {
    if (mode === "burner" && burner) {
      return {
        publicKey: burner.publicKey.toBase58(),
        async signAndSend(transaction, blockhash) {
          const tx = VersionedTransaction.deserialize(fromBase64(transaction));
          tx.sign([burner]);
          return submit(tx, blockhash);
        },
      };
    }
    const signTransaction = adapter.signTransaction;
    if (mode === "adapter" && adapterAddress && signTransaction) {
      return {
        publicKey: adapterAddress,
        async signAndSend(transaction, blockhash) {
          const tx = VersionedTransaction.deserialize(fromBase64(transaction));
          return submit(await signTransaction(tx), blockhash);
        },
      };
    }
    return null;
  }, [mode, burner, adapterAddress, adapter.signTransaction]);

  const value: WalletUi = {
    address,
    mode,
    label: mode === "burner" ? "Burner wallet" : (adapter.wallet?.adapter.name ?? "Wallet"),
    balance: balance.data?.usdc ?? null,
    connecting: mode === "adapter" && adapter.connecting,
    dialogOpen,
    setDialogOpen,
    connectBurner,
    connectBrowserWallet,
    disconnect,
    forgetBurnerWallet,
    requestTestUsdc: () => requestTestUsdc(),
    faucetPending,
    faucetError,
    refreshBalance,
  };

  return (
    <WalletUiContext value={value}>
      <TraderProvider trader={trader}>
        {children}
        <ConnectDialog />
      </TraderProvider>
    </WalletUiContext>
  );
}

export function WalletProviders({ children }: { children: ReactNode }) {
  // Wallet Standard wallets (Phantom, Solflare, Backpack and others) register themselves.
  const adapters = useMemo(() => [], []);
  return (
    <ConnectionProvider endpoint={DEVNET_ENDPOINT}>
      <WalletProvider wallets={adapters} autoConnect localStorageKey="prelist-wallet-name">
        <WalletState>{children}</WalletState>
      </WalletProvider>
    </ConnectionProvider>
  );
}
