import { RULES } from "../rules";

export interface LogNormalFit {
  median: number;
  /** Sample standard deviation of log values. */
  spread: number;
  count: number;
}

/** Fits a log-normal to day-one FDVs of comparable launches (market rules 7). */
export function fitLogNormal(values: readonly number[]): LogNormalFit {
  if (values.length < 2) throw new RangeError("need at least 2 values to fit");
  const logs = values.map((v) => {
    if (!(v > 0) || !Number.isFinite(v)) throw new RangeError(`values must be positive, got ${v}`);
    return Math.log(v);
  });
  const mean = logs.reduce((sum, x) => sum + x, 0) / logs.length;
  const variance = logs.reduce((sum, x) => sum + (x - mean) ** 2, 0) / (logs.length - 1);
  return { median: Math.exp(mean), spread: Math.sqrt(variance), count: values.length };
}

/** Uses a segment's comps only when it has enough of them; otherwise all comps. */
export function selectComps(
  segment: readonly number[],
  all: readonly number[],
): { values: readonly number[]; scope: "segment" | "all" } {
  return segment.length >= RULES.comps.minSegmentSize
    ? { values: segment, scope: "segment" }
    : { values: all, scope: "all" };
}
