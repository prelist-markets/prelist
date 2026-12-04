import {
  type CrossCheckSource,
  decideSettlement,
  RULES,
  resolveRung,
  type SettlementDecision,
} from "@prelist/core";
import type { SettlementData } from "@prelist/data";
import {
  dueForSettlement,
  escalateToReview,
  finishSettlement,
  getLadder,
  type Ladder,
  type PythSample,
  recordResolution,
  saveSettlement,
  scheduleSettlementCheck,
  unresolvedRungs,
} from "@prelist/db";
import { type Deps, MarketNotExpiredError } from "../ports";
import { pythCrossCheck } from "./sample";

/** The chain clock can trail wall-clock time; retry a "not expired" resolve this soon. */
const NOT_EXPIRED_RETRY_SECONDS = 15;
/** After an unexpected error, look again in a minute. */
const ERROR_RETRY_SECONDS = 60;

type Resolution = Extract<SettlementDecision, { type: "resolve" | "resolve-all-no" }>;

/** The decision and evidence draft saved before any rung is resolved. */
interface SavedSettlement {
  decision: Resolution;
  evidence: Record<string, unknown>;
}

/** Runs settlement for every ladder whose check is due. */
export async function settleDue(deps: Deps): Promise<void> {
  const now = deps.now();
  for (const ladder of await dueForSettlement(deps.db, new Date(now * 1000))) {
    try {
      await settleLadder(deps, ladder);
    } catch (err) {
      deps.log.error("settlement failed; will retry", { ladderId: ladder.id, error: String(err) });
      await scheduleSettlementCheck(
        deps.db,
        ladder.id,
        new Date((now + ERROR_RETRY_SECONDS) * 1000),
      );
    }
  }
}

/**
 * One settlement step for a ladder (market rules 4): decide, then either
 * schedule the next check, escalate, or resolve every rung and publish evidence.
 */
export async function settleLadder(deps: Deps, ladder: Ladder): Promise<void> {
  const saved = (ladder.settlement as SavedSettlement | null) ?? (await decide(deps, ladder));
  if (saved) await resolveAndPublish(deps, ladder, saved);
}

async function decide(deps: Deps, ladder: Ladder): Promise<SavedSettlement | null> {
  const now = deps.now();
  const settleTime = Math.floor(ladder.settleTime.getTime() / 1000);

  const data = await deps.data.settlementData(
    ladder.kind === "price"
      ? { kind: "price", settleTime, token: ladder.tokenMint, pool: ladder.referencePool as string }
      : { kind: "launch", settleTime, token: ladder.tokenMint },
  );

  let pythSamples: PythSample[] = [];
  let crossCheck: { source: CrossCheckSource; priceUsd: number } | null = data.crossCheck;
  if (ladder.kind === "price" && ladder.pythFeedId) {
    const pyth = await pythCrossCheck(deps, ladder);
    pythSamples = pyth.samples;
    // Pyth is preferred; with any minute missing, the backup pool stands in.
    if (pyth.price !== null) crossCheck = { source: "pyth", priceUsd: pyth.price };
  }

  const decision = decideSettlement({
    ...data,
    now,
    crossCheck: crossCheck ? { ...crossCheck, isRecheck: ladder.crossCheckWaited } : null,
  });
  deps.log.info("settlement decision", { ladderId: ladder.id, decision, errors: data.errors });

  switch (decision.type) {
    case "retry":
      await scheduleSettlementCheck(deps.db, ladder.id, new Date(decision.at * 1000));
      return null;
    case "wait":
      await scheduleSettlementCheck(deps.db, ladder.id, new Date(decision.at * 1000), {
        crossCheckWaited: true,
      });
      return null;
    case "manual-review":
      await escalateToReview(deps.db, ladder.id, decision.reason);
      return null;
    default: {
      const draft: SavedSettlement = {
        decision,
        evidence: draftEvidence(ladder, data, decision, crossCheck, pythSamples, now),
      };
      // If another run saved first, its decision wins so every rung uses one value.
      return (await saveSettlement(
        deps.db,
        ladder.id,
        draft as unknown as Record<string, unknown>,
      )) as unknown as SavedSettlement;
    }
  }
}

async function resolveAndPublish(deps: Deps, ladder: Ladder, saved: SavedSettlement) {
  const { decision } = saved;
  for (const rung of await unresolvedRungs(deps.db, ladder.id)) {
    const outcome =
      decision.type === "resolve" ? resolveRung(rung.strikeUsd, decision.value) : "NO";
    let signature: string;
    try {
      ({ signature } = await deps.chain.resolveRung({
        marketAddress: rung.marketAddress,
        outcome,
      }));
    } catch (err) {
      if (!(err instanceof MarketNotExpiredError)) throw err;
      const at = deps.now() + NOT_EXPIRED_RETRY_SECONDS;
      deps.log.info("chain clock not past the close yet", { ladderId: ladder.id });
      await scheduleSettlementCheck(deps.db, ladder.id, new Date(at * 1000));
      return;
    }
    await recordResolution(deps.db, rung.id, {
      outcome,
      signature,
      at: new Date(deps.now() * 1000),
    });
    deps.log.info("rung resolved", { ladderId: ladder.id, index: rung.index, outcome });
  }

  const full = await getLadder(deps.db, ladder.id);
  await finishSettlement(deps.db, ladder.id, {
    ...saved.evidence,
    rungs: (full?.rungs ?? []).map((r) => ({
      index: r.index,
      strike: r.strikeUsd,
      market: r.marketAddress,
      outcome: r.outcome,
      signature: r.resolveSignature,
    })),
  });
  deps.log.info("ladder settled", { ladderId: ladder.id });
}

/** The evidence record (market rules 9), minus the rung signatures added after resolution. */
function draftEvidence(
  ladder: Ladder,
  data: SettlementData,
  decision: Resolution,
  crossCheck: { source: CrossCheckSource; priceUsd: number } | null,
  pythSamples: PythSample[],
  now: number,
): Record<string, unknown> {
  const resolved = decision.type === "resolve" ? decision : null;
  const twap = resolved?.source === "backup-twap" ? data.backupTwap : data.twap;
  const windowMinutes =
    (ladder.kind === "price"
      ? RULES.priceLadder.twapWindowSeconds
      : RULES.launchLadder.twapWindowSeconds) / 60;
  return {
    ladderId: ladder.id,
    ruleVersion: `${ladder.kind}-${ladder.ruleVersion}`,
    settleTime: ladder.settleTime.toISOString(),
    decidedAt: new Date(now * 1000).toISOString(),
    value: resolved
      ? {
          usd: resolved.value,
          method:
            ladder.kind === "price" ? `twap-${windowMinutes}m` : `twap-${windowMinutes}m-x-supply`,
          source: resolved.source,
          twapUsd: twap?.value ?? null,
          coverage: twap?.coverage ?? null,
        }
      : null,
    allNoReason: decision.type === "resolve-all-no" ? decision.reason : null,
    inputs: {
      pool: data.reference?.pool ?? null,
      candles: data.reference?.candles ?? [],
      backupPool: data.backup?.pool ?? null,
      backupCandles: data.backup?.candles ?? [],
      // Candles are each pool's own rate against its other token (market rules 4.1).
      referenceQuote: data.reference?.counterToken ?? null,
      backupQuote: data.backup?.counterToken ?? null,
      solUsdPool: data.solUsd?.pool ?? null,
      solUsdCandles: data.solUsd?.candles ?? [],
      poolLiquidityUsd: data.poolLiquidityUsd,
      totalSupply: data.totalSupply ?? null,
      pythSamples: pythSamples.map((s) => ({
        sampleTime: s.sampleTime.toISOString(),
        priceUsd: s.priceUsd,
        confUsd: s.confUsd,
        publishTime: s.publishTime.toISOString(),
        postedSlot: s.postedSlot,
        account: s.account,
      })),
    },
    sources: data.sources,
    checks: {
      crossCheckSource: resolved?.crossCheck?.source ?? null,
      crossCheckPriceUsd: resolved?.crossCheck ? (crossCheck?.priceUsd ?? null) : null,
      crossCheckDiffPct: resolved?.crossCheck ? resolved.crossCheck.diff * 100 : null,
      fallback: resolved?.fallback ?? null,
      manualReview: false,
      dataErrors: data.errors,
    },
  };
}
