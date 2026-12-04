import { Keypair } from "@solana/web3.js";

const BURNER_KEY = "prelist-burner";

/**
 * A devnet-only wallet kept in this browser's storage, for trying Prelist without installing
 * anything. Anyone with access to this browser profile can use it, so it never holds real funds.
 */
export function loadBurner(): Keypair | null {
  try {
    const raw = localStorage.getItem(BURNER_KEY);
    if (!raw) return null;
    return Keypair.fromSecretKey(Uint8Array.from(JSON.parse(raw) as number[]));
  } catch {
    return null;
  }
}

export function createBurner(): Keypair {
  const keypair = Keypair.generate();
  try {
    localStorage.setItem(BURNER_KEY, JSON.stringify(Array.from(keypair.secretKey)));
  } catch {
    // Without storage the burner lasts for this page view only.
  }
  return keypair;
}

export function forgetBurner(): void {
  try {
    localStorage.removeItem(BURNER_KEY);
  } catch {
    // Nothing stored.
  }
}
