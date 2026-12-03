import type { PythPrice } from "@prelist/chain";
import { RULES } from "@prelist/core";
import type { Ladder } from "@prelist/db";
import { listLadders, pythSamplesFor, recordPythSample } from "@prelist/db";
import type { Deps } from "../ports";

/** A sample stands for its minute end only if Pyth published it within the minute before. */
const MAX_SAMPLE_AGE_SECONDS = 60;

function window(ladder: Ladder) {
  const end = Math.floor(ladder.settleTime.getTime() / 1000);
  return { start: end - RULES.priceLadder.twapWindowSeconds, end };
}

/**
 * Records the Pyth price for `sampleTime` (a grid minute end, market rules 4.3)
 * for every open price ladder whose settlement window contains it. Called a
 * few seconds before each minute ends: on-chain accounts hold only the latest
 * price, so the value at that moment must be read then or never.
 */
export async function samplePyth(deps: Deps, sampleTime: number): Promise<number> {
  if (sampleTime % 60 !== 0) throw new RangeError("sample time must be a minute end");
  const ladders = (await listLadders(deps.db, ["open", "settling"])).filter((l) => {
    if (l.kind !== "price" || !l.pythFeedId) return false;
    const { start, end } = window(l);
    return sampleTime > start && sampleTime <= end;
  });

  const reads = new Map<string, Promise<PythPrice | null>>();
  let recorded = 0;
  for (const ladder of ladders) {
    const feedId = ladder.pythFeedId as string;
    if (!reads.has(feedId)) reads.set(feedId, deps.pyth.read(feedId));
    let price: PythPrice | null;
    try {
      price = await (reads.get(feedId) as Promise<PythPrice | null>);
    } catch (err) {
      deps.log.warn("pyth read failed", { ladderId: ladder.id, error: String(err) });
      continue;
    }
    if (!price) {
      deps.log.warn("pyth account missing", { ladderId: ladder.id, feedId });
      continue;
    }
    if (price.publishTime > sampleTime || price.publishTime < sampleTime - MAX_SAMPLE_AGE_SECONDS) {
      deps.log.warn("pyth price too old or too new for this minute", {
        ladderId: ladder.id,
        sampleTime,
        publishTime: price.publishTime,
      });
      continue;
    }
    await recordPythSample(deps.db, {
      ladderId: ladder.id,
      sampleTime: new Date(sampleTime * 1000),
      feedId: price.feedId,
      account: price.account,
      priceUsd: price.priceUsd,
      confUsd: price.confUsd,
      publishTime: new Date(price.publishTime * 1000),
      postedSlot: price.postedSlot,
    });
    recorded += 1;
  }
  return recorded;
}

/**
 * The Pyth cross-check: the mean of the samples at each grid minute end.
 * Null unless every minute of the window has a sample (market rules 4.3).
 */
export async function pythCrossCheck(deps: Deps, ladder: Ladder) {
  const { start, end } = window(ladder);
  const samples = await pythSamplesFor(
    deps.db,
    ladder.id,
    new Date((start + 60) * 1000),
    new Date(end * 1000),
  );
  const minutes = (end - start) / 60;
  if (samples.length !== minutes) return { price: null, samples };
  const price = samples.reduce((sum, s) => sum + s.priceUsd, 0) / minutes;
  return { price, samples };
}
