export type Outcome = "YES" | "NO";

/** YES when the value is strictly above the strike; equality resolves NO (market rules 2). */
export function resolveRung(strike: number, value: number): Outcome {
  if (!Number.isFinite(strike) || !Number.isFinite(value)) {
    throw new RangeError("strike and value must be finite");
  }
  return value > strike ? "YES" : "NO";
}

/** Outcomes for rungs not yet resolved, so a restarted job never resolves a rung twice. */
export function pendingResolutions(
  rungs: readonly { strike: number; resolved: boolean }[],
  value: number,
): { index: number; outcome: Outcome }[] {
  return rungs.flatMap((rung, index) =>
    rung.resolved ? [] : [{ index, outcome: resolveRung(rung.strike, value) }],
  );
}

/** Every rung resolves NO, e.g. when a token has not launched by settlement. */
export function pendingAllNo(
  rungs: readonly { resolved: boolean }[],
): { index: number; outcome: Outcome }[] {
  return rungs.flatMap((rung, index) => (rung.resolved ? [] : [{ index, outcome: "NO" as const }]));
}
