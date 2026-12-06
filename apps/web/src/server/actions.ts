import "server-only";
import type {
  ActionError,
  ActionGetResponse,
  ActionPostResponse,
  CompletedAction,
} from "@solana/actions-spec";
import { getAssociatedTokenAddressSync } from "@solana/spl-token";
import { PublicKey } from "@solana/web3.js";
import { z } from "zod";
import { formatChance, formatOdds, formatShares, formatUsd } from "@/lib/format";
import { fromRaw, isTradable, ladderQuestion, ladderSubject, strikeFormat } from "@/lib/ladder";
import { formatCountdown } from "@/lib/time";
import { getChain } from "./clients";
import { recordFillsFor } from "./fills";
import { getLadderView, getLiveState } from "./ladders";
import { buildTrade, quoteTrade, TradeError } from "./trade";
import { requestTestUsdc } from "./wallet";

/** Solana devnet's CAIP-2 id, as the Actions SDK lists it. */
export const DEVNET_CHAIN_ID = "solana:EtWTRABZaYq6iMfeYKouRu166VU2xqa1";
const ACTION_VERSION = "2.4";

/** The Actions spec's CORS rules: open to every origin, but only on Actions routes. */
export const ACTION_HEADERS: Record<string, string> = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET,POST,PUT,OPTIONS",
  "Access-Control-Allow-Headers":
    "Content-Type, Authorization, Content-Encoding, Accept-Encoding, X-Accept-Action-Version, X-Accept-Blockchain-Ids",
  "Access-Control-Expose-Headers": "X-Action-Version, X-Blockchain-Ids",
  "X-Action-Version": ACTION_VERSION,
  "X-Blockchain-Ids": DEVNET_CHAIN_ID,
  "Cache-Control": "no-store",
};

export function actionJson(body: unknown, status = 200): Response {
  return Response.json(body, { status, headers: ACTION_HEADERS });
}

export function actionError(message: string, status = 400): Response {
  const body: ActionError = { message };
  return actionJson(body, status);
}

/** Largest blink trade: what one faucet request gives a new wallet. */
const MAX_BLINK_USDC = 1_000;

/** The ladder as a blink: its question, live odds, and a form to buy one rung. */
export async function ladderAction(id: string, origin: string): Promise<ActionGetResponse | null> {
  const ladder = await getLadderView(id);
  if (!ladder) return null;
  const icon = `${origin}/api/actions/ladder/${ladder.id}/icon`;
  const title = ladderQuestion(ladder);
  const now = Date.now();
  if (!isTradable(ladder, now)) {
    return {
      type: "action",
      icon,
      title,
      description:
        ladder.status === "settled"
          ? "This ladder has settled. Its evidence is published on Prelist."
          : "Trading on this ladder has closed.",
      label: "Trading closed",
      disabled: true,
    };
  }
  const fmt = strikeFormat(ladder.kind);
  const subject = ladderSubject(ladder);
  const live = await getLiveState(ladder).catch(() => null);
  const priced = ladder.rungs.flatMap((rung, i) => {
    const price = live?.rungs[i]?.yesPrice ?? null;
    return price === null ? [] : [{ rung, price }];
  });
  // Highest strike first, as on the ladder page.
  const options = [...priced].reverse().map(({ rung, price }, i, all) => ({
    label: `Above ${fmt.strike(rung.strike)} · YES ${formatOdds(price)}`,
    value: String(rung.index),
    // Open on the rung nearest a coin flip.
    selected:
      all.reduce(
        (best, o, j) =>
          Math.abs(o.price - 0.5) < Math.abs((all[best]?.price ?? 0) - 0.5) ? j : best,
        0,
      ) === i,
  }));
  const closes = formatCountdown(Date.parse(ladder.settleTime) - now);
  const odds = [...priced]
    .reverse()
    .map(({ rung, price }) => `${fmt.strike(rung.strike)} ${formatChance(price)}`)
    .join(" · ");
  return {
    type: "action",
    icon,
    title,
    description: `Chance ${subject} settles above each strike: ${odds}. Closes in ${closes}. Solana devnet with free test USDC; fees are covered.`,
    label: "Trade",
    links: {
      actions: [
        {
          type: "transaction",
          label: "Buy",
          href: `/api/actions/ladder/${ladder.id}?rung={rung}&side={side}&amount={amount}`,
          parameters: [
            { type: "select", name: "rung", label: "Strike", required: true, options },
            {
              type: "radio",
              name: "side",
              label: "Side",
              required: true,
              options: [
                {
                  label: `YES: ${subject} settles above it`,
                  value: "yes",
                  selected: true,
                },
                { label: `NO: ${subject} settles at or below it`, value: "no" },
              ],
            },
            {
              type: "number",
              name: "amount",
              label: "Test USDC to spend",
              required: true,
              min: 1,
              max: MAX_BLINK_USDC,
            },
          ],
        },
      ],
    },
  };
}

const buyInput = z.object({
  rung: z.coerce.number().int().min(0).max(31),
  side: z.enum(["yes", "no"]),
  amount: z
    .string()
    .regex(/^\d{1,4}(\.\d{1,6})?$/, "Enter an amount in USDC.")
    .refine((v) => Number(v) >= 1 && Number(v) <= MAX_BLINK_USDC, "Enter 1 to 1,000 USDC."),
  account: z.string().refine((v) => {
    try {
      return PublicKey.isOnCurve(new PublicKey(v));
    } catch {
      return false;
    }
  }, "Not a wallet address."),
});

async function usdcBalance(owner: string): Promise<number> {
  const { connection, network } = getChain();
  const account = getAssociatedTokenAddressSync(network.collateralMint, new PublicKey(owner));
  const info = await connection.getTokenAccountBalance(account, "confirmed").catch(() => null);
  return info ? Number(info.value.amount) / 10 ** network.collateralDecimals : 0;
}

/**
 * A sponsored buy for the blink's wallet. A wallet without enough test USDC gets 1,000 from the
 * devnet faucet first, so a blink works for someone who has never used Prelist.
 */
export async function buyFromBlink(
  id: string,
  input: Record<string, unknown>,
): Promise<ActionPostResponse> {
  const parsed = buyInput.safeParse(input);
  if (!parsed.success) {
    throw new TradeError("invalid", parsed.error.issues[0]?.message ?? "Invalid request.");
  }
  const { rung, side, amount, account } = parsed.data;
  const ladder = await getLadderView(id);
  if (!ladder) throw new TradeError("not_found", "This ladder doesn't exist.", 404);
  const strike = ladder.rungs.find((r) => r.index === rung)?.strike;
  if (strike === undefined) throw new TradeError("not_found", "This rung doesn't exist.", 404);

  let funded = false;
  if ((await usdcBalance(account)) < Number(amount)) {
    await requestTestUsdc({ wallet: account });
    funded = true;
    // The faucet replies once its transfer confirms; give the RPC a moment to catch up.
    for (let i = 0; i < 10 && (await usdcBalance(account)) < Number(amount); i++) {
      await new Promise((resolve) => setTimeout(resolve, 1_000));
    }
  }

  const request = { ladderId: id, rungIndex: rung, side, action: "buy" as const, amount };
  const quote = await quoteTrade({ ...request, trader: account });
  const built = await buildTrade({ ...request, trader: account, minOutput: quote.minOutput });
  const fmt = strikeFormat(ladder.kind);
  const subject = ladderSubject(ladder);
  const shares = formatShares(fromRaw(quote.output));
  const condition =
    side === "yes"
      ? `${subject} above ${fmt.strike(strike)}`
      : `${subject} at or below ${fmt.strike(strike)}`;
  return {
    type: "transaction",
    transaction: built.transaction,
    message: `Buy about ${shares} ${side.toUpperCase()} on ${condition} for ${formatUsd(Number(amount))} test USDC${funded ? ", after 1,000 free test USDC sent to your wallet" : ""}. Solana devnet.`,
    links: { next: { type: "post", href: `/api/actions/ladder/${id}/filled` } },
  };
}

const filledInput = z.object({
  account: z.string().min(32).max(44),
  signature: z.string().regex(/^[1-9A-HJ-NP-Za-km-z]{64,90}$/),
});

/** After the blink's trade confirms: record it for the portfolio and say where to see it. */
export async function blinkFilled(
  id: string,
  input: unknown,
  origin: string,
): Promise<CompletedAction> {
  const parsed = filledInput.safeParse(input);
  const ladder = await getLadderView(id);
  if (parsed.success) {
    // Reads the confirmed transaction from the chain; anything that isn't a Prelist trade is ignored.
    await recordFillsFor(parsed.data.signature).catch((error) =>
      console.error("recording blink fill failed", parsed.data.signature, error),
    );
  }
  return {
    type: "completed",
    icon: `${origin}/api/actions/ladder/${id}/icon`,
    title: ladder ? ladderQuestion(ladder) : "Prelist",
    description: `Done. See the position at ${origin}/portfolio and follow the ladder at ${origin}/l/${id}.`,
    label: "Bought",
  };
}
