import { fileURLToPath } from "node:url";
import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { beforeEach, describe, expect, it } from "vitest";
import type { Db } from "../src/client";
import {
  addRung,
  createLadder,
  dueForSettlement,
  escalateToReview,
  fillsFor,
  finishSettlement,
  getEvidence,
  getLadder,
  laddersBeingCreated,
  listLadders,
  openLadder,
  ping,
  pythSamplesFor,
  recordFills,
  recordPythSample,
  recordResolution,
  recordSnapshot,
  rungsByMarket,
  scheduleSettlementCheck,
  snapshotsFor,
  tradableRungs,
  unresolvedRungs,
} from "../src/queries";
import * as schema from "../src/schema";

const MIGRATIONS = fileURLToPath(new URL("../migrations", import.meta.url));
const SETTLE = new Date("2026-12-11T16:00:00Z");
const SOL = "So11111111111111111111111111111111111111112";

let db: Db;

beforeEach(async () => {
  const pglite = drizzle({ client: new PGlite(), schema });
  // Applying the generated SQL proves the migration itself is valid Postgres.
  await migrate(pglite, { migrationsFolder: MIGRATIONS });
  db = pglite;
});

const priceLadder = (overrides: Partial<schema.NewLadder> = {}): schema.NewLadder => ({
  kind: "price",
  title: "SOL on Fri 11 Dec",
  assetSymbol: "SOL",
  tokenMint: SOL,
  referencePool: "Czfq3xZZDmsdGdUyrNLtRhGc47cXcZtLG4crryfu44zE",
  pythFeedId: "ef0d8b6fda2ceba41da15d4095d1da392a0d2f8ed0c6c7bc0f4cfac8c280b56d",
  settleTime: SETTLE,
  ruleVersion: 1,
  model: { spot: 66.5, sigma: 0.6, years: 0.02 },
  ...overrides,
});

const rung = (ladderId: string, index: number, overrides: Partial<schema.NewRung> = {}) => ({
  ladderId,
  index,
  strikeUsd: 60 + index * 2,
  initialPriceBps: 9000 - index * 1500,
  liquidityUsdc: 25_000_000n,
  marketAddress: `Market${index}${ladderId.slice(0, 8)}`,
  marketId: 100 + index,
  createSignature: `sig-create-${index}`,
  ...overrides,
});

async function openLadderWithRungs(count = 3, overrides: Partial<schema.NewLadder> = {}) {
  const ladder = await createLadder(db, priceLadder(overrides));
  for (let i = 0; i < count; i++) await addRung(db, rung(ladder.id, i));
  await openLadder(db, ladder.id);
  return ladder;
}

describe("ladders", () => {
  it("creates a ladder as 'creating' and opens it once", async () => {
    const ladder = await createLadder(db, priceLadder());
    expect(ladder.status).toBe("creating");
    expect(ladder.crossCheckWaited).toBe(false);
    expect(await laddersBeingCreated(db)).toHaveLength(1);

    expect(await openLadder(db, ladder.id)).toBe(true);
    expect(await openLadder(db, ladder.id)).toBe(false);
    expect((await getLadder(db, ladder.id))?.status).toBe("open");
  });

  it("requires a reference pool for price ladders but not launch ladders", async () => {
    await expect(createLadder(db, priceLadder({ referencePool: null }))).rejects.toThrow();
    const launch = await createLadder(
      db,
      priceLadder({ kind: "launch", referencePool: null, pythFeedId: null }),
    );
    expect(launch.referencePool).toBeNull();
  });

  it("lists ladders by status, soonest settlement first", async () => {
    await openLadderWithRungs(1, { settleTime: new Date("2026-12-18T16:00:00Z") });
    await openLadderWithRungs(1, { settleTime: SETTLE });
    await createLadder(db, priceLadder());
    const open = await listLadders(db, ["open"]);
    expect(open.map((l) => l.settleTime.toISOString())).toEqual([
      SETTLE.toISOString(),
      "2026-12-18T16:00:00.000Z",
    ]);
  });

  it("returns null for an unknown ladder", async () => {
    expect(await getLadder(db, "00000000-0000-0000-0000-000000000000")).toBeNull();
  });
});

describe("rungs", () => {
  it("stores rungs in index order with exact bigint liquidity", async () => {
    const ladder = await createLadder(db, priceLadder());
    await addRung(db, rung(ladder.id, 1));
    await addRung(db, rung(ladder.id, 0, { liquidityUsdc: 9_007_199_254_740_993n }));
    const stored = await getLadder(db, ladder.id);
    expect(stored?.rungs.map((r) => r.index)).toEqual([0, 1]);
    expect(stored?.rungs[0]?.liquidityUsdc).toBe(9_007_199_254_740_993n);
  });

  it("is safe to repeat after a restart, but rejects a different market at the same index", async () => {
    const ladder = await createLadder(db, priceLadder());
    const first = await addRung(db, rung(ladder.id, 0));
    const again = await addRung(db, rung(ladder.id, 0));
    expect(again.id).toBe(first.id);
    await expect(addRung(db, rung(ladder.id, 0, { marketAddress: "Other" }))).rejects.toThrow(
      /conflicts/,
    );
  });

  it("enforces the pm-AMM starting price range", async () => {
    const ladder = await createLadder(db, priceLadder());
    await expect(addRung(db, rung(ladder.id, 0, { initialPriceBps: 99 }))).rejects.toThrow();
    await expect(addRung(db, rung(ladder.id, 0, { initialPriceBps: 9901 }))).rejects.toThrow();
  });
});

describe("settlement", () => {
  it("finds ladders past their settle time whose check is due", async () => {
    const ladder = await openLadderWithRungs();
    expect(await dueForSettlement(db, new Date(SETTLE.getTime() - 1000))).toHaveLength(0);
    expect(await dueForSettlement(db, SETTLE)).toHaveLength(1);

    const retryAt = new Date(SETTLE.getTime() + 5 * 60_000);
    await scheduleSettlementCheck(db, ladder.id, retryAt);
    expect(await dueForSettlement(db, new Date(SETTLE.getTime() + 60_000))).toHaveLength(0);
    const due = await dueForSettlement(db, retryAt);
    expect(due.map((l) => l.status)).toEqual(["settling"]);
  });

  it("remembers that the cross-check already waited", async () => {
    const ladder = await openLadderWithRungs();
    await scheduleSettlementCheck(db, ladder.id, SETTLE, { crossCheckWaited: true });
    expect((await getLadder(db, ladder.id))?.crossCheckWaited).toBe(true);
    await scheduleSettlementCheck(db, ladder.id, SETTLE);
    expect((await getLadder(db, ladder.id))?.crossCheckWaited).toBe(true);
  });

  it("never records a second outcome for a rung (edge case 7)", async () => {
    const ladder = await openLadderWithRungs(2);
    const [first] = await unresolvedRungs(db, ladder.id);
    const at = new Date(SETTLE.getTime() + 60_000);
    expect(
      await recordResolution(db, first?.id as string, { outcome: "YES", signature: "s1", at }),
    ).toBe(true);
    expect(
      await recordResolution(db, first?.id as string, { outcome: "NO", signature: "s2", at }),
    ).toBe(false);

    const stored = await getLadder(db, ladder.id);
    expect(stored?.rungs[0]).toMatchObject({ outcome: "YES", resolveSignature: "s1" });
    expect(await unresolvedRungs(db, ladder.id)).toHaveLength(1);
  });

  it("settles only when every rung is resolved, and finishing twice is harmless", async () => {
    const ladder = await openLadderWithRungs(2);
    await expect(finishSettlement(db, ladder.id, { value: 1 })).rejects.toThrow(/unresolved/);

    for (const r of await unresolvedRungs(db, ladder.id)) {
      await recordResolution(db, r.id, { outcome: "NO", signature: `s${r.index}`, at: SETTLE });
    }
    await finishSettlement(db, ladder.id, { value: 1 });
    await finishSettlement(db, ladder.id, { value: 2 });

    expect((await getLadder(db, ladder.id))?.status).toBe("settled");
    expect((await getEvidence(db, ladder.id))?.payload).toEqual({ value: 1 });
    expect(await dueForSettlement(db, new Date(SETTLE.getTime() + 3_600_000))).toHaveLength(0);
  });

  it("stops automatic settlement once escalated to review", async () => {
    const ladder = await openLadderWithRungs();
    await escalateToReview(db, ladder.id, "cross-check-mismatch");
    expect(await getLadder(db, ladder.id)).toMatchObject({
      status: "review",
      reviewReason: "cross-check-mismatch",
    });
    expect(await dueForSettlement(db, new Date(SETTLE.getTime() + 3_600_000))).toHaveLength(0);
    await scheduleSettlementCheck(db, ladder.id, SETTLE);
    expect((await getLadder(db, ladder.id))?.status).toBe("review");
  });
});

describe("snapshots and Pyth samples", () => {
  it("keeps one snapshot per time and source", async () => {
    const ladder = await openLadderWithRungs();
    const takenAt = new Date(SETTLE.getTime() - 3_600_000);
    await recordSnapshot(db, {
      ladderId: ladder.id,
      takenAt,
      source: "pool",
      valueUsd: 66.5,
      rungYesPrices: [0.9, 0.5, 0.1],
    });
    await recordSnapshot(db, { ladderId: ladder.id, takenAt, source: "pool", valueUsd: 99 });
    const rows = await snapshotsFor(db, ladder.id, "pool");
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ valueUsd: 66.5, rungYesPrices: [0.9, 0.5, 0.1] });
  });

  it("keeps the first Pyth sample per grid minute and reads a window", async () => {
    const ladder = await openLadderWithRungs();
    const sample = (minute: number, price: number) => ({
      ladderId: ladder.id,
      sampleTime: new Date(SETTLE.getTime() - minute * 60_000),
      feedId: "ef0d8b6f",
      account: "7UVimffxr9ow1uXYxsr4LHAcV58mLzhmwaeKvJ1pjLiE",
      priceUsd: price,
      confUsd: 0.03,
      publishTime: new Date(SETTLE.getTime() - minute * 60_000 - 2_000),
      postedSlot: 380_000_000 + minute,
    });
    for (const m of [0, 1, 2, 3, 4, 5]) await recordPythSample(db, sample(m, 66 + m / 10));
    await recordPythSample(db, sample(0, 1));

    const window = await pythSamplesFor(
      db,
      ladder.id,
      new Date(SETTLE.getTime() - 4 * 60_000),
      SETTLE,
    );
    expect(window.map((s) => s.priceUsd)).toEqual([66.4, 66.3, 66.2, 66.1, 66]);
  });

  it("deletes a ladder's rows with it", async () => {
    const ladder = await openLadderWithRungs();
    await recordSnapshot(db, { ladderId: ladder.id, takenAt: SETTLE, source: "pool" });
    await db.delete(schema.ladders);
    expect(await db.select().from(schema.rungs)).toHaveLength(0);
    expect(await db.select().from(schema.snapshots)).toHaveLength(0);
  });
});

describe("wallet activity", () => {
  const WALLET = "s6XsQj8BFCZzaFXbJASQBefgxJk7zpJpysmc8nyDDtg";
  const buy = (ladderId: string, overrides: Partial<schema.NewFill> = {}): schema.NewFill => ({
    signature: "sig-buy",
    wallet: WALLET,
    ladderId,
    rungIndex: 1,
    kind: "buy",
    side: "YES",
    usdc: 10_000_000n,
    shares: 17_569_521n,
    blockTime: new Date("2026-12-04T05:00:00Z"),
    ...overrides,
  });

  it("maps market addresses to rungs and lists only ladders past creation", async () => {
    const open = await openLadderWithRungs(2);
    const creating = await createLadder(
      db,
      priceLadder({ settleTime: new Date("2026-12-12T16:00:00Z") }),
    );
    await addRung(db, rung(creating.id, 0, { marketAddress: "MarketCreating" }));

    const found = await rungsByMarket(db, [`Market1${open.id.slice(0, 8)}`, "Unknown"]);
    expect(found.map((r) => [r.ladderId, r.index])).toEqual([[open.id, 1]]);
    expect(await rungsByMarket(db, [])).toEqual([]);

    const markets = (await tradableRungs(db)).map((r) => r.marketAddress).sort();
    expect(markets).toEqual([`Market0${open.id.slice(0, 8)}`, `Market1${open.id.slice(0, 8)}`]);
  });

  it("records a transaction's fills once and lists a wallet's fills oldest first", async () => {
    const ladder = await openLadderWithRungs(2);
    await recordFills(db, [
      buy(ladder.id, { signature: "late", blockTime: new Date("2026-12-04T06:00:00Z") }),
    ]);
    await recordFills(db, [buy(ladder.id)]);
    await recordFills(db, [buy(ladder.id)]);
    await recordFills(db, []);
    await recordFills(db, [buy(ladder.id, { signature: "other", wallet: "Someone" })]);

    const mine = await fillsFor(db, WALLET);
    expect(mine.map((f) => f.signature)).toEqual(["sig-buy", "late"]);
    expect(mine[0]?.shares).toBe(17_569_521n);
  });

  it("keeps one row per rung for a claim that covers several rungs", async () => {
    const ladder = await openLadderWithRungs(3);
    await recordFills(db, [
      buy(ladder.id, { signature: "claim", kind: "claim", rungIndex: 0 }),
      buy(ladder.id, { signature: "claim", kind: "claim", rungIndex: 2, side: "NO" }),
    ]);
    expect(await fillsFor(db, WALLET)).toHaveLength(2);
  });

  it("rejects negative amounts", async () => {
    const ladder = await openLadderWithRungs(1);
    await expect(recordFills(db, [buy(ladder.id, { usdc: -1n })])).rejects.toThrow();
  });
});

it("answers a health ping", async () => {
  expect(await ping(db)).toBe(true);
});
