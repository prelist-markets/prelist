const MONTHS = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
] as const;

/**
 * Wallet-facing rung name, e.g. "SOL > $151 · 4 Dec 16:00 UTC". The program
 * prefixes token names with "YES - " / "NO - " and keeps 32 characters, so the
 * question comes first and the date last.
 */
export function rungName(input: {
  subject: string;
  strikeUsd: number;
  settleTime: number;
}): string {
  const date = new Date(input.settleTime * 1_000);
  const when = `${date.getUTCDate()} ${MONTHS[date.getUTCMonth()]} ${pad(date.getUTCHours())}:${pad(date.getUTCMinutes())} UTC`;
  const name = `${input.subject} > ${formatUsd(input.strikeUsd)} · ${when}`;
  if (byteLength(name) > 64) throw new RangeError(`rung name too long: ${name}`);
  return name;
}

/** Compact USD for names: $0.0025, $151, $1,500, $250M, $1.2B. */
export function formatUsd(value: number): string {
  if (!(value > 0) || !Number.isFinite(value)) throw new RangeError(`invalid amount ${value}`);
  if (value >= 1e9) return `$${trim(value / 1e9)}B`;
  if (value >= 1e6) return `$${trim(value / 1e6)}M`;
  if (value >= 1) return `$${value.toLocaleString("en-US", { maximumFractionDigits: 2 })}`;
  return `$${value.toLocaleString("en-US", { maximumSignificantDigits: 4 })}`;
}

function trim(value: number): string {
  return Number(value.toFixed(3)).toString();
}

function byteLength(text: string): number {
  return new TextEncoder().encode(text).length;
}

function pad(value: number): string {
  return value.toString().padStart(2, "0");
}
