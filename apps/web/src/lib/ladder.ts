// Shapes shared by the server routes and the browser. Plain JSON: numbers, strings, no bigint.

import { formatSettlementValue, formatStrike } from "./format";
import { formatUtc } from "./time";

export type LadderStatus = "creating" | "open" | "settling" | "settled" | "review";
export type Outcome = "YES" | "NO";
export type TradeSide = "yes" | "no";

export interface RungView {
  index: number;
  strike: number;
  initialPrice: number;
  liquidityUsdc: number;
  market: string;
  outcome: Outcome | null;
  resolveSignature: string | null;
}

export interface LadderView {
  id: string;
  kind: "price" | "launch";
  title: string;
  assetSymbol: string;
  tokenMint: string;
  referencePool: string | null;
  hasPythFeed: boolean;
  /** ISO time; trading stops and the settlement window ends here. */
  settleTime: string;
  ruleVersion: number;
  status: LadderStatus;
  reviewReason: string | null;
  /** Settlement value V, once decided. */
  settlementValue: number | null;
  /** Rungs in ascending strike order. */
  rungs: RungView[];
  /** Launch ladders only: the launch and where the starting odds came from. */
  launch: LaunchInfo | null;
}

export interface LaunchInfo {
  /** ISO time of the announced launch. */
  launchTime: string;
  /** Where the launch time was announced. */
  source: string;
  saleFdvUsd: number | null;
  median: number;
  spread: number;
  comps: number;
  /** Lowest and highest comp day-one ÷ sale price. */
  ratioRange: [number, number] | null;
}

export interface LiveRung {
  index: number;
  /** Marginal YES price before fees; null once trading has closed and before resolution. */
  yesPrice: number | null;
  winner: Outcome | null;
}

export interface LiveState {
  /** Server time of the read, unix ms. */
  at: number;
  rungs: LiveRung[];
  spot: { priceUsd: number; fetchedAt: string } | null;
}

export interface LiveResponse {
  status: LadderStatus;
  settlementValue: number | null;
  live: LiveState;
}

/** Buy shares with test USDC, or sell shares back to the rung's pool for test USDC. */
export type TradeAction = "buy" | "sell";

export interface QuoteRequest {
  ladderId: string;
  rungIndex: number;
  side: TradeSide;
  action: TradeAction;
  /** Up to 6 decimals, as typed: USDC to spend on a buy, shares to sell on a sale. */
  amount: string;
  /** Connected wallet; quotes simulate as the keeper until one is connected. */
  trader?: string;
}

export interface Quote {
  action: TradeAction;
  /** Raw 6-decimal token amounts as strings: USDC in and shares out on a buy, the reverse on a sale. */
  amountIn: string;
  output: string;
  minOutput: string;
  slippageBps: number;
  feeUsdc: number;
  /** USDC per share after the fee: paid on a buy, received on a sale. */
  averagePrice: number;
  quotedAt: number;
}

export interface TradeRequest extends QuoteRequest {
  trader: string;
  minOutput: string;
}

export interface TradeTransaction {
  /** v0 transaction, base64, still needing the trader's signature (and signed by the sponsor). */
  transaction: string;
  /** Prelist pays the network fee and account rent. */
  sponsored: boolean;
  blockhash: string;
  lastValidBlockHeight: number;
}

/** A bet that the value settles in (lower strike, upper strike]: YES below, NO above. */
export interface RangeQuoteRequest {
  ladderId: string;
  /** Rung indexes; the lower one has the lower strike. */
  lowerIndex: number;
  upperIndex: number;
  /** Total test USDC to spend, as typed. */
  amount: string;
  trader?: string;
}

export interface RangeQuote {
  /** Raw 6-decimal USDC: the total, and how it splits across the two legs. */
  amountIn: string;
  lowerAmount: string;
  upperAmount: string;
  /** Raw shares out: YES on the lower rung, NO on the upper. */
  lowerShares: string;
  upperShares: string;
  lowerMinOutput: string;
  upperMinOutput: string;
  slippageBps: number;
  feeUsdc: number;
  /** Chance the value lands in the range, from the two rungs' prices before the trade. */
  chance: number;
  quotedAt: number;
}

export interface RangeTradeRequest extends RangeQuoteRequest {
  trader: string;
  lowerAmount: string;
  upperAmount: string;
  lowerMinOutput: string;
  upperMinOutput: string;
}

export interface ApiError {
  error: { code: string; message: string };
}

export const SLIPPAGE_BPS = 100;
export const USDC_DECIMALS = 6;

/** Trading stops this long before the close so a signed trade can't land after it. */
export const CLOSE_BUFFER_MS = 15_000;

export function isTradable(ladder: LadderView, now: number): boolean {
  return ladder.status === "open" && now < Date.parse(ladder.settleTime) - CLOSE_BUFFER_MS;
}

/**
 * Human amount of a 6-decimal token (test USDC or shares) to raw base units; null for anything
 * that isn't a plain positive amount.
 */
export function toRawUsdc(amount: string): bigint | null {
  const match = /^(\d{1,9})(?:\.(\d{0,6}))?$/.exec(amount.trim());
  if (!match) return null;
  const raw = BigInt(match[1] ?? "0") * 1_000_000n + BigInt((match[2] ?? "").padEnd(6, "0"));
  return raw > 0n ? raw : null;
}

export function fromRaw(raw: string | bigint): number {
  return Number(raw) / 10 ** USDC_DECIMALS;
}

/** The question a ladder answers, as its page title and in lists. */
export function ladderQuestion(
  ladder: Pick<LadderView, "kind" | "assetSymbol" | "settleTime">,
): string {
  const when = formatUtc(ladder.settleTime);
  return ladder.kind === "price"
    ? `Where will ${ladder.assetSymbol} settle on ${when}?`
    : `What will ${ladder.assetSymbol}'s FDV be on ${when}?`;
}

/** What a rung asks about: the token's price, or its FDV for a launch ladder. */
export function ladderSubject(ladder: Pick<LadderView, "kind" | "assetSymbol">): string {
  return ladder.kind === "launch" ? `${ladder.assetSymbol} FDV` : ladder.assetSymbol;
}

export interface StrikeFormat {
  strike: (value: number | null | undefined) => string;
  /** A settlement value, with enough precision to read against the strikes. */
  value: (value: number | null | undefined) => string;
  /** "$54.00–55.50", or "$500K–750K"; open ends read "< $54.00" and "> $55.50". */
  range: (lower: number | null, upper: number | null) => string;
}

export function strikeFormat(kind: LadderView["kind"]): StrikeFormat {
  // FDVs read best at a few significant figures ($353K, $1.25M); a settled FDV keeps one more,
  // since it is read against the strikes.
  const fdv = (v: number | null | undefined, digits: number) =>
    formatStrike(v === null || v === undefined ? v : Number(v.toPrecision(digits)), "fdv");
  const strike = (v: number | null | undefined) =>
    kind === "launch" ? fdv(v, 3) : formatStrike(v);
  return {
    strike,
    value: kind === "launch" ? (v) => fdv(v, 4) : formatSettlementValue,
    range: (lower, upper) =>
      lower === null
        ? `< ${strike(upper)}`
        : upper === null
          ? `> ${strike(lower)}`
          : `${strike(lower)}–${strike(upper).replace("$", "")}`,
  };
}
