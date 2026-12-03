// Display-only number formatting. Math always uses raw values; these return strings for the UI.
// Follows the house number spec: no scientific notation, no signed zero, "--" for missing values,
// zero-subscript for tiny prices, K/M/B/T only where abbreviation is allowed.

export type Context = "compact" | "detailed";

const MISSING = "--";
const MINUS = "−";
const SUBSCRIPT = "₀₁₂₃₄₅₆₇₈₉";

function isMissing(value: number | null | undefined): value is null | undefined {
  return value === null || value === undefined || !Number.isFinite(value);
}

/** Splits a positive number into significant digits and a decimal point position: 0.d₁d₂… × 10^point. */
function toDigits(abs: number): { digits: string; point: number } {
  const [mantissa = "0", exponent] = String(abs).split("e");
  const [int = "0", frac = ""] = mantissa.split(".");
  let digits = int + frac;
  let point = int.length + (exponent ? Number(exponent) : 0);
  const lead = digits.length - digits.replace(/^0+/, "").length;
  digits = digits.slice(lead);
  point -= lead;
  return digits === "" ? { digits: "0", point: 1 } : { digits, point };
}

/**
 * Rounds |value| half away from zero to `decimals` places, working on the shortest decimal
 * representation so 1.005 rounds to 1.01 rather than to the binary value's 1.00.
 */
function fixed(abs: number, decimals: number): string {
  const { digits, point } = toDigits(abs);
  const keep = point + decimals;
  let kept: bigint;
  if (keep < 0) {
    kept = 0n;
  } else {
    kept = BigInt(digits.slice(0, keep).padEnd(keep, "0") || "0");
    if ((digits[keep] ?? "0") >= "5") kept += 1n;
  }
  const raw = kept.toString().padStart(decimals + 1, "0");
  const int = raw.slice(0, raw.length - decimals);
  const frac = raw.slice(raw.length - decimals);
  return decimals > 0 ? `${int}.${frac}` : int;
}

function withCommas(text: string): string {
  const [int = "0", frac] = text.split(".");
  const grouped = int.replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  return frac === undefined ? grouped : `${grouped}.${frac}`;
}

function trimZeros(text: string): string {
  return text.includes(".") ? text.replace(/\.?0+$/, "") : text;
}

function isZeroText(text: string): boolean {
  return !/[1-9]/.test(text);
}

/** Leading zeros after the decimal point of a number below 1, e.g. 0.00005835 → 4. */
function leadingZeros(abs: number): number {
  return abs >= 1 ? 0 : -toDigits(abs).point;
}

function subscript(n: number): string {
  return String(n)
    .split("")
    .map((d) => SUBSCRIPT[Number(d)])
    .join("");
}

/** 0.00005835 with 2 significant digits → "0.0₄58". */
function zeroSubscript(abs: number, sig: number): string {
  const rounded = fixed(abs, leadingZeros(abs) + sig);
  const after = rounded.split(".")[1] ?? "";
  const zeros = after.length - after.replace(/^0+/, "").length;
  const significant = after.slice(zeros).replace(/0+$/, "") || "0";
  return `0.0${subscript(zeros)}${significant}`;
}

const TIERS: [number, string][] = [
  [1e12, "T"],
  [1e9, "B"],
  [1e6, "M"],
  [1e3, "K"],
];

/** 1234.5 → "1.2K". Moves up a tier when rounding reaches 1000 (999,950 → "1M"). */
function abbreviate(abs: number, decimals: number): string {
  for (let i = 0; i < TIERS.length; i++) {
    const [size, suffix] = TIERS[i] as [number, string];
    if (abs < size) continue;
    const scaled = fixed(abs / size, decimals);
    if (Number(scaled) >= 1000 && i > 0) {
      const [bigger, biggerSuffix] = TIERS[i - 1] as [number, string];
      return trimZeros(fixed(abs / bigger, decimals)) + biggerSuffix;
    }
    return trimZeros(scaled) + suffix;
  }
  return trimZeros(fixed(abs, decimals));
}

function sign(value: number, signed: boolean, text: string): string {
  if (isZeroText(text)) return "";
  if (value < 0) return MINUS;
  return signed ? "+" : "";
}

type SignOptions = { context?: Context; signed?: boolean };

/** USD value: balances, volume, PnL. "$1,234.50", compact "$1.2K", tiny "<$0.01". */
export function formatUsd(
  value: number | null | undefined,
  { context = "detailed", signed = false }: SignOptions = {},
): string {
  if (isMissing(value)) return MISSING;
  if (value === 0) return "$0.00";
  const abs = Math.abs(value);
  const text = fixed(abs, 2);
  if (isZeroText(text)) return `${value < 0 ? MINUS : signed ? "+" : ""}<$0.01`;
  const body = context === "compact" && abs >= 1000 ? abbreviate(abs, 1) : withCommas(text);
  return `${sign(value, signed, text)}$${body}`;
}

/** Price of one token. Never abbreviated; zero-subscript below $0.001. */
export function formatTokenPrice(
  value: number | null | undefined,
  context: Context = "detailed",
): string {
  if (isMissing(value)) return MISSING;
  if (value === 0) return "$0.00";
  const abs = Math.abs(value);
  const compact = context === "compact";
  const minus = value < 0 ? MINUS : "";
  let body: string;
  if (abs >= 1000) body = withCommas(fixed(abs, 2));
  else if (abs >= 100) body = fixed(abs, compact ? 0 : 2);
  else if (abs >= 1) body = fixed(abs, compact ? 1 : 3);
  else if (leadingZeros(abs) >= 3) body = zeroSubscript(abs, compact ? 2 : 4);
  else body = fixed(abs, Math.min(8, leadingZeros(abs) + (compact ? 3 : 5)));
  return `${minus}$${body}`;
}

/**
 * Token quantity. Decimals depend on the token's USD price so that rounding never hides more
 * than $0.01 (compact) or $0.0001 (detailed). Abbreviates only in compact summaries.
 */
export function formatTokenAmount(
  value: number | null | undefined,
  { priceUsd, context = "detailed" }: { priceUsd?: number; context?: Context } = {},
): string {
  if (isMissing(value)) return MISSING;
  if (value === 0) return "0";
  const abs = Math.abs(value);
  const compact = context === "compact";
  const [threshold, max] = compact ? [0.01, 6] : [0.0001, 12];
  // Very cheap tokens would otherwise round to whole units: keep 3 significant digits in
  // compact views and at least 2 decimals in detailed ones.
  const intDigits = abs >= 1 ? Math.floor(Math.log10(abs)) + 1 : 1;
  const floor = compact ? Math.max(0, 3 - intDigits) : 2;
  const decimals =
    priceUsd && priceUsd > 0
      ? Math.min(max, Math.max(floor, Math.ceil(-Math.log10(threshold / priceUsd))))
      : 4;
  const text = fixed(abs, decimals);
  const minus = value < 0 ? MINUS : "";
  const tiny = leadingZeros(abs) >= 3;
  if (isZeroText(text) && !tiny) return `${minus}<${fixed(10 ** -decimals, decimals)}`;
  if (tiny) return minus + zeroSubscript(abs, compact ? 2 : 4);
  if (compact && abs >= 1000) return minus + abbreviate(abs, 1);
  return minus + withCommas(trimZeros(text));
}

/** Percent given in percent units: 12.345 → "12.35%". */
export function formatPercent(
  value: number | null | undefined,
  { context = "detailed", signed = false }: SignOptions = {},
): string {
  if (isMissing(value)) return MISSING;
  if (value === 0) return "0.00%";
  const abs = Math.abs(value);
  const decimals = abs >= 1000 ? (context === "compact" ? 0 : 1) : abs >= 100 ? 1 : 2;
  const text = fixed(abs, decimals);
  if (isZeroText(text)) return `${value < 0 ? MINUS : signed ? "+" : ""}<0.01%`;
  return `${sign(value, signed, text)}${withCommas(text)}%`;
}

export function formatRatio(value: number | null | undefined): string {
  if (isMissing(value)) return MISSING;
  if (value === 0) return "0x";
  const abs = Math.abs(value);
  const text = fixed(abs, 2);
  if (isZeroText(text)) return "<0.01x";
  return `${value < 0 ? MINUS : ""}${withCommas(trimZeros(text))}x`;
}

/**
 * Price of a YES or NO share, which is also its implied probability: 0.366 → "37¢",
 * detailed "36.6¢". The pm-AMM keeps prices inside 1–99¢, but quotes in flight can leave it.
 */
export function formatOdds(
  probability: number | null | undefined,
  context: Context = "compact",
): string {
  if (isMissing(probability)) return MISSING;
  const cents = Math.min(100, Math.max(0, probability * 100));
  const decimals = context === "compact" ? 0 : 1;
  const step = 10 ** -decimals;
  if (cents > 0 && cents < step / 2) return `<${fixed(step, decimals)}¢`;
  if (cents < 100 && cents > 100 - step / 2) return `>${fixed(100 - step, decimals)}¢`;
  return `${fixed(cents, decimals)}¢`;
}

/** Implied chance as a whole percent: 0.366 → "37%", never "0%" or "100%" for a live price. */
export function formatChance(probability: number | null | undefined): string {
  if (isMissing(probability)) return MISSING;
  const pct = Math.min(100, Math.max(0, probability * 100));
  if (pct > 0 && pct < 0.5) return "<1%";
  if (pct < 100 && pct >= 99.5) return ">99%";
  return `${fixed(pct, 0)}%`;
}

/**
 * Ladder strike. Strikes are exact values fixed by the rules, so price strikes keep every
 * significant digit (never "$67.1" for $67.05). FDV strikes are round numbers and abbreviate.
 */
export function formatStrike(
  value: number | null | undefined,
  kind: "price" | "fdv" = "price",
): string {
  if (isMissing(value)) return MISSING;
  const abs = Math.abs(value);
  if (kind === "fdv") return `$${abbreviate(abs, 2)}`;
  if (abs >= 1) return `$${withCommas(fixed(abs, 2))}`;
  if (abs > 0 && leadingZeros(abs) >= 3) return `$${zeroSubscript(abs, 4)}`;
  return `$${trimZeros(fixed(abs, 8))}`;
}

/**
 * A settlement value V. Shown with more precision than strikes, so a value just above a strike
 * ($67.5057 against $67.50) reads as above it.
 */
export function formatSettlementValue(value: number | null | undefined): string {
  if (isMissing(value)) return MISSING;
  const abs = Math.abs(value);
  if (abs >= 1) return `$${withCommas(fixed(abs, 4))}`;
  if (abs > 0 && leadingZeros(abs) >= 3) return `$${zeroSubscript(abs, 6)}`;
  return `$${fixed(abs, Math.min(10, leadingZeros(abs) + 6))}`;
}

/**
 * Rung shares (YES or NO tokens, 6 decimals, each paying at most 1 USDC): always two decimals
 * with separators, never abbreviated, because they appear in order entry and fills.
 */
export function formatShares(value: number | null | undefined): string {
  if (isMissing(value)) return MISSING;
  const abs = Math.abs(value);
  const text = fixed(abs, 2);
  if (isZeroText(text)) return abs === 0 ? "0.00" : "<0.01";
  return (value < 0 ? MINUS : "") + withCommas(text);
}

/** Full-precision plain decimal for copy, export and screen readers. Never scientific notation. */
export function plainDecimal(value: number | null | undefined): string {
  if (isMissing(value)) return "";
  const abs = Math.abs(value);
  const { digits, point } = toDigits(abs);
  let text: string;
  if (point <= 0) text = `0.${"0".repeat(-point)}${digits}`;
  else if (point >= digits.length) text = digits + "0".repeat(point - digits.length);
  else text = `${digits.slice(0, point)}.${digits.slice(point)}`;
  return (value < 0 && digits !== "0" ? "-" : "") + text;
}

export function hasSubscript(text: string): boolean {
  return /[₀-₉]/.test(text);
}
