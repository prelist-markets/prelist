import "server-only";
import { LAMPORTS_PER_SOL, PublicKey } from "@solana/web3.js";
import { z } from "zod";
import type { AdminOverview, KeeperHealth } from "@/lib/admin";
import { getChain, keeperAuthority } from "./clients";
import { env } from "./env";
import { getSponsor } from "./sponsor";
import { TradeError } from "./trade";

/** The keeper answers /health quickly; creation builds every rung on chain and takes longer. */
const HEALTH_TIMEOUT_MS = 8_000;
const CREATE_TIMEOUT_MS = 110_000;

async function solBalance(owner: PublicKey | undefined): Promise<number | null> {
  if (!owner) return null;
  const lamports = await getChain()
    .connection.getBalance(owner, "confirmed")
    .catch(() => null);
  return lamports === null ? null : lamports / LAMPORTS_PER_SOL;
}

async function keeperHealth(): Promise<KeeperHealth | null> {
  const base = env().KEEPER_URL;
  if (!base) return null;
  // An unhealthy keeper still answers with its full status, as a 503.
  const response = await fetch(new URL("/health", base), {
    cache: "no-store",
    signal: AbortSignal.timeout(HEALTH_TIMEOUT_MS),
  }).catch(() => null);
  return ((await response?.json().catch(() => null)) as KeeperHealth | null) ?? null;
}

export async function getAdminOverview(): Promise<AdminOverview> {
  const sponsor = getSponsor()?.publicKey;
  const [health, keeperSol, sponsorSol] = await Promise.all([
    keeperHealth(),
    solBalance(keeperAuthority()),
    solBalance(sponsor),
  ]);
  return {
    keeperUrl: env().KEEPER_URL ?? null,
    health,
    keeper: { address: keeperAuthority().toBase58(), sol: keeperSol },
    sponsor: sponsor ? { address: sponsor.toBase58(), sol: sponsorSol } : null,
  };
}

export const createLadderRequest = z.object({
  symbol: z
    .string()
    .trim()
    .min(1)
    .max(12)
    .regex(/^[A-Za-z0-9$._-]+$/, "Use letters and numbers for the symbol."),
  mint: z
    .string()
    .trim()
    .refine((value) => {
      try {
        return new PublicKey(value).toBase58() === value;
      } catch {
        return false;
      }
    }, "Enter a Solana mint address."),
  pythFeedId: z
    .string()
    .trim()
    .regex(/^(0x)?[0-9a-fA-F]{64}$/, "A Pyth feed id is 64 hex characters.")
    .nullable(),
  /** Unix ms of the close; null for the next daily close. */
  settleTime: z.number().int().positive().nullable(),
  budgetUsdc: z.number().positive().max(10_000),
});

/**
 * Forwards a creation request with the operator's own token. The web app never stores the
 * keeper's admin token; the keeper checks it.
 */
export async function createLadder(
  input: z.infer<typeof createLadderRequest>,
  token: string,
): Promise<{ ladderId: string }> {
  const base = env().KEEPER_URL;
  if (!base) throw new TradeError("disabled", "No keeper is configured for this site.", 503);
  if (input.settleTime !== null && input.settleTime % 60_000 !== 0) {
    throw new TradeError("invalid", "The close must be on a whole minute.");
  }
  const response = await fetch(new URL("/admin/ladders", base), {
    method: "POST",
    headers: { "content-type": "application/json", authorization: `Bearer ${token}` },
    body: JSON.stringify({
      symbol: input.symbol.toUpperCase(),
      mint: input.mint,
      pythFeedId: input.pythFeedId,
      budgetUsdc: input.budgetUsdc,
      ...(input.settleTime === null
        ? {}
        : { settleTime: new Date(input.settleTime).toISOString() }),
    }),
    cache: "no-store",
    signal: AbortSignal.timeout(CREATE_TIMEOUT_MS),
  }).catch((error: unknown) => {
    console.error("keeper create request failed", error);
    const timedOut = error instanceof Error && error.name === "TimeoutError";
    throw new TradeError(
      timedOut ? "timeout" : "unavailable",
      timedOut
        ? "The keeper is still building the ladder. It finishes on its own; check the home page in a minute."
        : "The keeper is unreachable right now.",
      504,
    );
  });
  const body = (await response.json().catch(() => null)) as {
    ladderId?: string;
    error?: unknown;
  } | null;
  if (response.status === 401) throw new TradeError("token", "That admin token is wrong.", 401);
  if (response.status === 404) {
    throw new TradeError("disabled", "Ladder creation is turned off on the keeper.", 503);
  }
  if (!response.ok || !body?.ladderId) {
    const detail = typeof body?.error === "string" ? body.error : "the request was rejected";
    throw new TradeError("rejected", `The keeper couldn't create it: ${detail}.`, 422);
  }
  return { ladderId: body.ladderId };
}
