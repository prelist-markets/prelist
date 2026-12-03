import { DataError } from "./errors";

/** Parses a non-negative decimal string from the API; null and junk become null. */
export function parseUsd(value: string | null | undefined): number | null {
  if (value === null || value === undefined || value === "") return null;
  const n = Number(value);
  return Number.isFinite(n) && n >= 0 ? n : null;
}

/**
 * Raw on-chain supply. The API sends integers as decimal strings such as
 * "8799426380196533246.0", beyond float precision, so parse to bigint.
 */
export function parseRawAmount(value: string | null | undefined): bigint | null {
  if (!value) return null;
  const match = /^(\d+)(?:\.0*)?$/.exec(value);
  return match ? BigInt(match[1] as string) : null;
}

/** ISO 8601 timestamp to unix seconds. */
export function parseIsoSeconds(value: string | null | undefined): number | null {
  if (!value) return null;
  const ms = Date.parse(value);
  return Number.isFinite(ms) ? Math.floor(ms / 1000) : null;
}

export interface OhlcvRow {
  /** Start of the interval, unix seconds. */
  time: number;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
}

/** Validates `ohlcv_list` rows: `[timestamp, open, high, low, close, volume]`. */
export function parseOhlcvList(list: readonly (readonly number[])[]): OhlcvRow[] {
  return list.map((row, i) => {
    if (row.length !== 6 || !row.every((v) => typeof v === "number" && Number.isFinite(v))) {
      throw new DataError(`malformed ohlcv row ${i}: ${JSON.stringify(row)}`);
    }
    const [time, open, high, low, close, volume] = row as [
      number,
      number,
      number,
      number,
      number,
      number,
    ];
    if (!Number.isInteger(time) || !(close > 0)) {
      throw new DataError(`invalid ohlcv row ${i}: ${JSON.stringify(row)}`);
    }
    return { time, open, high, low, close, volume };
  });
}
