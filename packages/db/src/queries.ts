import { and, asc, eq, gte, inArray, isNull, lte, or, sql } from "drizzle-orm";
import type { Db } from "./client";
import {
  type Evidence,
  evidence,
  type Fill,
  fills,
  type Ladder,
  ladders,
  type NewFill,
  type NewLadder,
  type NewRung,
  type PythSample,
  pythSamples,
  type Rung,
  rungs,
  snapshots,
} from "./schema";

// Ladders --------------------------------------------------------------------

export async function createLadder(db: Db, ladder: NewLadder): Promise<Ladder> {
  const [row] = await db.insert(ladders).values(ladder).returning();
  if (!row) throw new Error("ladder insert returned nothing");
  return row;
}

export async function getLadder(db: Db, id: string): Promise<(Ladder & { rungs: Rung[] }) | null> {
  const [ladder] = await db.select().from(ladders).where(eq(ladders.id, id));
  if (!ladder) return null;
  const ladderRungs = await db
    .select()
    .from(rungs)
    .where(eq(rungs.ladderId, id))
    .orderBy(asc(rungs.index));
  return { ...ladder, rungs: ladderRungs };
}

/** Ladders in the given states, soonest settlement first. */
export function listLadders(db: Db, statuses: Ladder["status"][]): Promise<Ladder[]> {
  return db
    .select()
    .from(ladders)
    .where(inArray(ladders.status, statuses))
    .orderBy(asc(ladders.settleTime));
}

/** The ladder for a token and close, if one exists in any state. */
export async function findLadder(
  db: Db,
  tokenMint: string,
  settleTime: Date,
): Promise<Ladder | null> {
  const [row] = await db
    .select()
    .from(ladders)
    .where(and(eq(ladders.tokenMint, tokenMint), eq(ladders.settleTime, settleTime)));
  return row ?? null;
}

/** Rungs are created one transaction at a time; a restart resumes ladders still "creating". */
export function laddersBeingCreated(db: Db): Promise<Ladder[]> {
  return listLadders(db, ["creating"]);
}

/** Opens a ladder once all its rungs exist. Returns false if it wasn't "creating". */
export async function openLadder(db: Db, id: string): Promise<boolean> {
  const rows = await db
    .update(ladders)
    .set({ status: "open" })
    .where(and(eq(ladders.id, id), eq(ladders.status, "creating")))
    .returning({ id: ladders.id });
  return rows.length === 1;
}

// Rungs ----------------------------------------------------------------------

/**
 * Records a rung created on chain. Repeating it after a restart returns the
 * stored row instead of failing.
 */
export async function addRung(db: Db, rung: NewRung): Promise<Rung> {
  const [inserted] = await db.insert(rungs).values(rung).onConflictDoNothing().returning();
  if (inserted) return inserted;
  const [existing] = await db
    .select()
    .from(rungs)
    .where(and(eq(rungs.ladderId, rung.ladderId), eq(rungs.index, rung.index)));
  if (!existing || existing.marketAddress !== rung.marketAddress) {
    throw new Error(`rung ${rung.index} of ladder ${rung.ladderId} conflicts with a stored rung`);
  }
  return existing;
}

// Settlement -----------------------------------------------------------------

/** Ladders past their settle time whose next check is due. */
export function dueForSettlement(db: Db, now: Date): Promise<Ladder[]> {
  return db
    .select()
    .from(ladders)
    .where(
      and(
        inArray(ladders.status, ["open", "settling"]),
        lte(ladders.settleTime, now),
        or(isNull(ladders.nextCheckAt), lte(ladders.nextCheckAt, now)),
      ),
    )
    .orderBy(asc(ladders.settleTime));
}

/** Marks a ladder as settling and sets when the keeper looks again. */
export async function scheduleSettlementCheck(
  db: Db,
  id: string,
  at: Date,
  options: { crossCheckWaited?: boolean } = {},
): Promise<void> {
  await db
    .update(ladders)
    .set({
      status: "settling",
      nextCheckAt: at,
      ...(options.crossCheckWaited === undefined
        ? {}
        : { crossCheckWaited: options.crossCheckWaited }),
    })
    .where(and(eq(ladders.id, id), inArray(ladders.status, ["open", "settling"])));
}

export function unresolvedRungs(db: Db, ladderId: string): Promise<Rung[]> {
  return db
    .select()
    .from(rungs)
    .where(and(eq(rungs.ladderId, ladderId), isNull(rungs.outcome)))
    .orderBy(asc(rungs.index));
}

/**
 * Stores a rung's on-chain resolution. A rung already resolved is left alone,
 * so a restarted job never records a second outcome (edge case 7).
 */
export async function recordResolution(
  db: Db,
  rungId: string,
  result: { outcome: "YES" | "NO"; signature: string; at: Date },
): Promise<boolean> {
  const rows = await db
    .update(rungs)
    .set({ outcome: result.outcome, resolveSignature: result.signature, resolvedAt: result.at })
    .where(and(eq(rungs.id, rungId), isNull(rungs.outcome)))
    .returning({ id: rungs.id });
  return rows.length === 1;
}

/**
 * Stores the evidence and closes the ladder. Evidence goes first and is
 * written once, so a crash between the two statements is repaired by rerunning.
 */
export async function finishSettlement(
  db: Db,
  ladderId: string,
  payload: Record<string, unknown>,
): Promise<void> {
  const open = await unresolvedRungs(db, ladderId);
  if (open.length > 0) {
    throw new Error(`ladder ${ladderId} still has ${open.length} unresolved rungs`);
  }
  await db.insert(evidence).values({ ladderId, payload }).onConflictDoNothing();
  await db
    .update(ladders)
    .set({ status: "settled", nextCheckAt: null })
    .where(eq(ladders.id, ladderId));
}

/**
 * Saves the settlement decision once. Returns what is stored, which is the
 * earlier decision if one was already saved.
 */
export async function saveSettlement(
  db: Db,
  ladderId: string,
  settlement: Record<string, unknown>,
): Promise<Record<string, unknown>> {
  await db
    .update(ladders)
    .set({ settlement })
    .where(and(eq(ladders.id, ladderId), isNull(ladders.settlement)));
  const [row] = await db
    .select({ settlement: ladders.settlement })
    .from(ladders)
    .where(eq(ladders.id, ladderId));
  if (!row?.settlement) throw new Error(`ladder ${ladderId} not found`);
  return row.settlement;
}

/** The rules escalated: stop automatic settlement until a person decides. */
export async function escalateToReview(db: Db, ladderId: string, reason: string): Promise<void> {
  await db
    .update(ladders)
    .set({ status: "review", nextCheckAt: null, reviewReason: reason })
    .where(
      and(eq(ladders.id, ladderId), inArray(ladders.status, ["creating", "open", "settling"])),
    );
}

export async function getEvidence(db: Db, ladderId: string): Promise<Evidence | null> {
  const [row] = await db.select().from(evidence).where(eq(evidence.ladderId, ladderId));
  return row ?? null;
}

// Wallet activity -------------------------------------------------------------

/** Rungs by market address, with their ladder's id. Unknown addresses are left out. */
export function rungsByMarket(db: Db, markets: string[]): Promise<Rung[]> {
  if (markets.length === 0) return Promise.resolve([]);
  return db.select().from(rungs).where(inArray(rungs.marketAddress, markets));
}

/** Every rung market of ladders past creation, for matching a wallet's tokens to rungs. */
export function tradableRungs(
  db: Db,
): Promise<Pick<Rung, "ladderId" | "index" | "marketAddress">[]> {
  return db
    .select({ ladderId: rungs.ladderId, index: rungs.index, marketAddress: rungs.marketAddress })
    .from(rungs)
    .innerJoin(ladders, eq(rungs.ladderId, ladders.id))
    .where(inArray(ladders.status, ["open", "settling", "settled", "review"]));
}

/** Saves a transaction's fills once; resending the same signature changes nothing. */
export async function recordFills(db: Db, rows: NewFill[]): Promise<void> {
  if (rows.length === 0) return;
  await db.insert(fills).values(rows).onConflictDoNothing();
}

/** A wallet's fills, oldest first. */
export function fillsFor(db: Db, wallet: string): Promise<Fill[]> {
  return db
    .select()
    .from(fills)
    .where(eq(fills.wallet, wallet))
    .orderBy(asc(fills.blockTime), asc(fills.id));
}

// Snapshots and samples -------------------------------------------------------

export async function recordSnapshot(
  db: Db,
  snapshot: {
    ladderId: string;
    takenAt: Date;
    source: string;
    valueUsd?: number | null;
    rungYesPrices?: number[] | null;
  },
): Promise<void> {
  await db.insert(snapshots).values(snapshot).onConflictDoNothing();
}

export function snapshotsFor(db: Db, ladderId: string, source: string) {
  return db
    .select()
    .from(snapshots)
    .where(and(eq(snapshots.ladderId, ladderId), eq(snapshots.source, source)))
    .orderBy(asc(snapshots.takenAt));
}

/** Stores one Pyth sample per grid minute; the first sample taken for a minute wins. */
export async function recordPythSample(db: Db, sample: Omit<PythSample, "id">): Promise<void> {
  await db.insert(pythSamples).values(sample).onConflictDoNothing();
}

/** Samples for sample times in [from, to], oldest first. */
export function pythSamplesFor(db: Db, ladderId: string, from: Date, to: Date) {
  return db
    .select()
    .from(pythSamples)
    .where(
      and(
        eq(pythSamples.ladderId, ladderId),
        gte(pythSamples.sampleTime, from),
        lte(pythSamples.sampleTime, to),
      ),
    )
    .orderBy(asc(pythSamples.sampleTime));
}

/** Cheap connectivity check for the keeper's health endpoint. */
export async function ping(db: Db): Promise<boolean> {
  await db.execute(sql`select 1`);
  return true;
}
