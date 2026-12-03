import { getLadder, listLadders, recordSnapshot } from "@prelist/db";
import type { Deps } from "../ports";

export const SNAPSHOT_INTERVAL_SECONDS = 300;

/**
 * Stores each open ladder's reference price and rung YES prices, for charts,
 * calibration (market rules 8) and audit. One row per interval, so reruns are free.
 */
export async function takeSnapshots(deps: Deps): Promise<void> {
  const now = deps.now();
  const takenAt = new Date(
    Math.floor(now / SNAPSHOT_INTERVAL_SECONDS) * SNAPSHOT_INTERVAL_SECONDS * 1000,
  );
  for (const ladder of await listLadders(deps.db, ["open"])) {
    if (ladder.settleTime.getTime() <= now * 1000) continue;
    try {
      const full = await getLadder(deps.db, ladder.id);
      const rungYesPrices = await deps.chain.yesPrices(
        full?.rungs.map((r) => r.marketAddress) ?? [],
      );
      let valueUsd: number | null = null;
      if (ladder.referencePool) {
        const pool = await deps.data.getPool(ladder.referencePool);
        valueUsd =
          pool?.baseToken === ladder.tokenMint
            ? pool.baseTokenPriceUsd
            : (pool?.quoteTokenPriceUsd ?? null);
      }
      await recordSnapshot(deps.db, {
        ladderId: ladder.id,
        takenAt,
        source: "pool",
        valueUsd,
        // Calibration needs every rung's price; a partial row would misalign indexes.
        rungYesPrices: rungYesPrices.every((p) => p !== null) ? (rungYesPrices as number[]) : null,
      });
    } catch (err) {
      deps.log.warn("snapshot failed", { ladderId: ladder.id, error: String(err) });
    }
  }
}
