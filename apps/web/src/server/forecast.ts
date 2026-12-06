import "server-only";
import { snapshotsFor } from "@prelist/db";
import { type ForecastPoint, forecastBand } from "@/lib/forecast";
import type { LadderView } from "@/lib/ladder";
import { memo } from "./cache";
import { getDb } from "./clients";

interface ForecastSource {
  id: string;
  kind: LadderView["kind"];
  rungs: { index: number; strike: number }[];
}

/**
 * The market's forecast over time, from the keeper's 5-minute snapshots: the median and middle
 * 50% implied by the rung prices, and the token's price when the ladder has one. Snapshots with
 * prices out of order are skipped rather than drawn wrong.
 */
export const getForecastHistory = memo(
  60_000,
  (ladder: ForecastSource) => ladder.id,
  async (ladder: ForecastSource): Promise<ForecastPoint[]> => {
    const rows = await snapshotsFor(getDb(), ladder.id, "pool");
    const byIndex = [...ladder.rungs].sort((a, b) => a.index - b.index);
    const order = byIndex
      .map((rung, position) => ({ position, strike: rung.strike }))
      .sort((a, b) => a.strike - b.strike);
    const strikes = order.map((o) => o.strike);
    const scale = ladder.kind === "launch" ? "log" : "linear";
    return rows.flatMap((row) => {
      const prices = row.rungYesPrices;
      if (!prices || prices.length !== byIndex.length) return [];
      const band = forecastBand(
        strikes,
        order.map((o) => prices[o.position] as number),
        scale,
      );
      return band ? [{ t: row.takenAt.getTime(), spot: row.valueUsd ?? null, ...band }] : [];
    });
  },
);
