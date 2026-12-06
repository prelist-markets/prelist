import "server-only";
import { toChainError } from "@prelist/chain";
import { getAssociatedTokenAddressSync } from "@solana/spl-token";
import { PublicKey } from "@solana/web3.js";
import { z } from "zod";
import { memo } from "./cache";
import { getChain } from "./clients";
import { allow } from "./sponsor";
import { TradeError } from "./trade";

const FAUCET_URL = "https://pm-amm-devnet.vercel.app/api/faucet";

const address = z.string().refine((value) => {
  try {
    return PublicKey.isOnCurve(new PublicKey(value));
  } catch {
    return false;
  }
}, "not a wallet address");

// A v0 transaction is at most 1,232 bytes, about 1,644 base64 characters.
export const sendRequest = z.object({
  transaction: z.string().min(100).max(1_700),
  blockhash: z.string().min(32).max(44),
  // Blink transactions arrive without it: the Actions spec returns only the transaction.
  lastValidBlockHeight: z.number().int().positive().optional(),
});

export const faucetRequest = z.object({ wallet: address });

/** Sends a signed transaction through the server's RPC and waits for confirmation. */
export async function sendSigned(
  input: z.infer<typeof sendRequest>,
  client: string,
): Promise<{ signature: string }> {
  if (!allow(`send:${client}`, 120, 60 * 60_000)) {
    throw new TradeError("rate", "Too many requests. Try again in a few minutes.", 429);
  }
  const { connection } = getChain();
  let signature: string;
  try {
    signature = await connection.sendRawTransaction(Buffer.from(input.transaction, "base64"), {
      maxRetries: 3,
      preflightCommitment: "confirmed",
    });
  } catch (error) {
    throw explainSend(error);
  }
  // Without the sender's height, the current one is a safe upper bound: an expired
  // transaction is only reported a little later, never a landed one missed.
  const lastValidBlockHeight =
    input.lastValidBlockHeight ??
    (await connection.getLatestBlockhash("confirmed")).lastValidBlockHeight;
  const result = await connection.confirmTransaction(
    { signature, blockhash: input.blockhash, lastValidBlockHeight },
    "confirmed",
  );
  if (result.value.err) {
    throw explainSend(new Error(JSON.stringify(result.value.err)));
  }
  return { signature };
}

function explainSend(error: unknown): TradeError {
  const chain = toChainError(error);
  const text = `${chain.message} ${chain.logs.join(" ")}`;
  if (chain.is("slippageExceeded") || /"Custom":6007/.test(text)) {
    return new TradeError(
      "slippage",
      "The price moved past your 1% limit before it filled. Nothing was spent.",
      409,
    );
  }
  if (chain.is("insufficientBalance") || /insufficient (funds|lamports)/i.test(text)) {
    return new TradeError("balance", "Not enough test USDC or shares in this wallet.", 409);
  }
  if (chain.is("marketExpired")) {
    return new TradeError("closed", "Trading closed before the trade landed.", 409);
  }
  if (/blockhash not found|block height exceeded/i.test(text)) {
    return new TradeError("expired", "The trade took too long to sign. Try again.", 409);
  }
  console.error("send failed", chain.message, chain.logs.slice(-5));
  return new TradeError("failed", "The trade didn't go through. Nothing was spent.", 502);
}

/** Test USDC from the pm-AMM devnet faucet (1,000 per request; it sends no SOL). */
export async function requestTestUsdc(
  input: z.infer<typeof faucetRequest>,
): Promise<{ amount: number; signature: string }> {
  if (!allow(`faucet:${input.wallet}`, 3, 60 * 60_000)) {
    throw new TradeError("rate", "This wallet has had test USDC recently. Try again later.", 429);
  }
  const response = await fetch(FAUCET_URL, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ wallet: input.wallet }),
    signal: AbortSignal.timeout(30_000),
  }).catch(() => null);
  const body = (await response?.json().catch(() => null)) as {
    ok?: boolean;
    amount?: number;
    signature?: string;
  } | null;
  if (!response?.ok || !body?.ok || !body.signature) {
    throw new TradeError("faucet", "The test USDC faucet is unavailable. Try again shortly.", 502);
  }
  return { amount: body.amount ?? 0, signature: body.signature };
}

/** Test USDC balance of a wallet, in whole USDC. */
export const getUsdcBalance = memo(
  3_000,
  (owner: string) => owner,
  async (owner: string): Promise<number> => {
    const { connection, network } = getChain();
    const account = getAssociatedTokenAddressSync(network.collateralMint, new PublicKey(owner));
    const info = await connection.getTokenAccountBalance(account, "confirmed").catch(() => null);
    return info ? Number(info.value.amount) / 10 ** network.collateralDecimals : 0;
  },
);

export function isWalletAddress(value: string): boolean {
  return address.safeParse(value).success;
}
