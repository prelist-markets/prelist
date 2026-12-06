import { RULES } from "@prelist/core";
import { getEvidence, getLadder, listLadders, pythSamplesFor } from "@prelist/db";
import { describe, expect, it } from "vitest";
import {
  createLaunchLadder,
  createPriceLadder,
  ensureDailyLadders,
  ensureWeeklyLadders,
  type LaunchLadderModel,
  type PriceLadderModel,
  resumeCreating,
} from "../src/jobs/create";
import { samplePyth } from "../src/jobs/sample";
import { settleDue } from "../src/jobs/settle";
import { takeSnapshots } from "../src/jobs/snapshot";
import { beforeMinuteEnd, everyMinute, everyMinutes, Scheduler } from "../src/scheduler";
import { createServer } from "../src/server";
import {
  BACKUP_POOL,
  kit,
  priceSettlement,
  quietLogger,
  REF_POOL,
  SOL_ASSET,
  type TestKit,
} from "./fakes";

interface EvidencePayload {
  ruleVersion: string;
  value: Record<string, unknown>;
  checks: { crossCheckSource: string | null };
  inputs: { pool: string; backupPool: string; pythSamples: unknown[] };
  rungs: { signature: string }[];
}

/** Thu 10 Dec 2026 15:00 UTC, one hour before a test close. */
const START = Date.UTC(2026, 11, 10, 15, 0, 0) / 1000;
const T = START + 3600;

async function openLadder(k: TestKit, budgetUsdc = 60) {
  const id = await createPriceLadder(k, { asset: SOL_ASSET, settleTime: T, budgetUsdc });
  const ladder = await getLadder(k.db, id);
  if (!ladder) throw new Error("missing ladder");
  return ladder;
}

/** Samples every minute end of the 5-minute window, as the scheduler would. */
async function sampleWindow(k: TestKit) {
  for (let t = T - 240; t <= T; t += 60) {
    k.clock.now = t - 3;
    await samplePyth(k, t);
  }
}

describe("create", () => {
  it("plans from the deepest trusted pool and opens a funded ladder", async () => {
    const k = await kit(START);
    const ladder = await openLadder(k);

    expect(ladder.status).toBe("open");
    expect(ladder.referencePool).toBe(REF_POOL);
    expect(ladder.pythFeedId).toBe(SOL_ASSET.pythFeedId);
    expect(ladder.rungs).toHaveLength(RULES.priceLadder.zScores.length);

    const model = ladder.model as unknown as PriceLadderModel;
    expect(model.spot).toBe(150);
    expect(model.sigma).toBeGreaterThan(0);
    const total = ladder.rungs.reduce((sum, r) => sum + r.liquidityUsdc, 0n);
    expect(total).toBe(60_000_000n);
    const strikes = ladder.rungs.map((r) => r.strikeUsd);
    expect([...strikes].sort((a, b) => a - b)).toEqual(strikes);
    expect(k.chain.createCalls.every((c) => c.endTs === T)).toBe(true);
    expect(k.chain.createCalls[0]?.name).toMatch(/^SOL > \$[\d.,]+ · 10 Dec 16:00 UTC$/);
  });

  it("resumes an interrupted ladder without creating any rung twice", async () => {
    const k = await kit(START);
    k.chain.failCreateAt = 2;
    await expect(
      createPriceLadder(k, { asset: SOL_ASSET, settleTime: T, budgetUsdc: 60 }),
    ).rejects.toThrow(/rpc timeout/);
    const [creating] = await listLadders(k.db, ["creating"]);
    expect((await getLadder(k.db, creating?.id as string))?.rungs).toHaveLength(2);

    await resumeCreating(k);
    const ladder = await getLadder(k.db, creating?.id as string);
    expect(ladder?.status).toBe("open");
    expect(ladder?.rungs).toHaveLength(6);
    const indexes = k.chain.createCalls.map((c) => c.index);
    expect(indexes).toEqual([0, 1, 2, 2, 3, 4, 5]);
  });

  it("opens a partial ladder when the close gets too near to finish", async () => {
    const k = await kit(START);
    k.chain.failCreateAt = 3;
    await expect(
      createPriceLadder(k, { asset: SOL_ASSET, settleTime: T, budgetUsdc: 60 }),
    ).rejects.toThrow();
    k.clock.now = T - 300;
    await resumeCreating(k);
    const [open] = await listLadders(k.db, ["open"]);
    expect((await getLadder(k.db, open?.id as string))?.rungs).toHaveLength(3);
  });

  it("opens a launch ladder that settles 16:00 UTC the day after launch", async () => {
    const k = await kit(START);
    // Launch Thu 10 Dec 19:00 UTC, so the ladder settles Fri 11 Dec 16:00 UTC (rules 3.2).
    const launchTime = T + 3 * 3600;
    const id = await createLaunchLadder(k, {
      symbol: "GARDEN",
      mint: "Grdn7iUTpmKmhaGRtvDf4sJzccE3Xg54R5HMFpbnmeta",
      launchTime,
      launchSource: "https://metadao.fi/companies/gardenly",
      median: 500_000,
      spread: 0.6,
      basis: { saleFdvUsd: 500_000, spreadSource: "test", comps: 0 },
      budgetUsdc: 60,
    });
    const ladder = await getLadder(k.db, id);
    expect(ladder?.kind).toBe("launch");
    expect(ladder?.status).toBe("open");
    expect(ladder?.referencePool).toBeNull();
    expect(ladder?.settleTime.getTime()).toBe((T + 86_400) * 1000);
    const model = ladder?.model as unknown as LaunchLadderModel;
    expect(model.launchTime).toBe(launchTime);
    const strikes = ladder?.rungs.map((r) => r.strikeUsd) ?? [];
    expect(strikes.length).toBeGreaterThanOrEqual(RULES.minStrikes);
    expect(Math.min(...strikes)).toBeLessThan(500_000);
    expect(Math.max(...strikes)).toBeGreaterThan(500_000);
    expect(k.chain.createCalls[0]?.name).toMatch(/^GARDEN FDV > \$[\d.,KM]+ · 11 Dec 16:00 UTC$/);
  });

  it("refuses a launch ladder after the launch", async () => {
    const k = await kit(START);
    await expect(
      createLaunchLadder(k, {
        symbol: "GARDEN",
        mint: "Grdn7iUTpmKmhaGRtvDf4sJzccE3Xg54R5HMFpbnmeta",
        launchTime: START - 60,
        launchSource: "https://metadao.fi/companies/gardenly",
        median: 500_000,
        spread: 0.6,
        basis: { saleFdvUsd: 500_000, spreadSource: "test", comps: 0 },
        budgetUsdc: 60,
      }),
    ).rejects.toThrow(/already happened/);
  });

  it("refuses a close nearer than the minimum lead", async () => {
    const k = await kit(T - RULES.minLeadSeconds + 60);
    await expect(
      createPriceLadder(k, { asset: SOL_ASSET, settleTime: T, budgetUsdc: 60 }),
    ).rejects.toThrow(/at least/);
  });

  it("creates the next daily ladder once", async () => {
    const k = await kit(START);
    await ensureDailyLadders(k, [SOL_ASSET], 60);
    await ensureDailyLadders(k, [SOL_ASSET], 60);
    const ladders = await listLadders(k.db, ["open"]);
    expect(ladders).toHaveLength(1);
    expect(ladders[0]?.settleTime.toISOString()).toBe("2026-12-10T16:00:00.000Z");
  });

  it("keeps a ladder open for the next Friday close", async () => {
    const k = await kit(START);
    await ensureWeeklyLadders(k, [SOL_ASSET], 60);
    await ensureWeeklyLadders(k, [SOL_ASSET], 60);
    const ladders = await listLadders(k.db, ["open"]);
    expect(ladders).toHaveLength(1);
    expect(ladders[0]?.settleTime.toISOString()).toBe("2026-12-11T16:00:00.000Z");
  });

  it("shares the Friday close between the daily and weekly ladders", async () => {
    const k = await kit(START);
    await ensureWeeklyLadders(k, [SOL_ASSET], 60);
    // Thursday after the close: the next daily close is Friday's.
    k.clock.now = Date.parse("2026-12-10T17:00:00Z") / 1000;
    await ensureDailyLadders(k, [SOL_ASSET], 60);
    const ladders = await listLadders(k.db, ["open"]);
    expect(ladders.map((l) => l.settleTime.toISOString())).toEqual(["2026-12-11T16:00:00.000Z"]);
  });
});

describe("settle", () => {
  it("does nothing before the close", async () => {
    const k = await kit(START);
    await openLadder(k);
    k.clock.now = T - 1;
    await settleDue(k);
    expect(k.data.settlementCalls).toHaveLength(0);
  });

  it("settles a price ladder with no human action, cross-checked by Pyth", async () => {
    const k = await kit(START);
    const ladder = await openLadder(k);
    await sampleWindow(k);
    const value = ladder.rungs[2]?.strikeUsd as number; // equal to a strike: that rung is NO

    k.data.settlement = priceSettlement(value);
    k.pythPrice = null;
    k.clock.now = T + 10;
    await settleDue(k);

    const settled = await getLadder(k.db, ladder.id);
    expect(settled?.status).toBe("settled");
    expect(settled?.rungs.map((r) => r.outcome)).toEqual(
      settled?.rungs.map((r) => (value > r.strikeUsd ? "YES" : "NO")),
    );
    expect(settled?.rungs[2]?.outcome).toBe("NO");

    const evidence = (await getEvidence(k.db, ladder.id))?.payload as unknown as EvidencePayload;
    expect(evidence.ruleVersion).toBe(`price-${RULES.version}`);
    expect(evidence.value).toMatchObject({
      usd: value,
      method: "twap-5m",
      source: "twap",
      coverage: 1,
    });
    expect(evidence.checks.crossCheckSource).toBe("pyth");
    expect(evidence.inputs.pythSamples).toHaveLength(5);
    expect(evidence.inputs.pool).toBe(REF_POOL);
    expect(evidence.inputs.backupPool).toBe(BACKUP_POOL);
    expect(evidence.rungs).toHaveLength(6);
    expect(evidence.rungs.every((r) => r.signature.startsWith("resolve-"))).toBe(true);
  });

  it("falls back to the backup pool as cross-check when a Pyth minute is missing", async () => {
    const k = await kit(START);
    const ladder = await openLadder(k);
    await sampleWindow(k);
    await k.db.delete((await import("@prelist/db")).schema.pythSamples);
    k.data.settlement = priceSettlement(150);
    k.clock.now = T + 10;
    await settleDue(k);
    const evidence = (await getEvidence(k.db, ladder.id))?.payload as unknown as EvidencePayload;
    expect(evidence.checks.crossCheckSource).toBe("backup-twap");
  });

  it("retries low coverage on the rules' schedule", async () => {
    const k = await kit(START);
    const ladder = await openLadder(k);
    k.data.settlement = priceSettlement(150, { valid: false });
    k.clock.now = T + 10;
    await settleDue(k);
    const stored = await getLadder(k.db, ladder.id);
    expect(stored?.status).toBe("settling");
    expect(stored?.nextCheckAt?.getTime()).toBe((T + 10 + 300) * 1000);
    expect(k.chain.resolveCalls).toHaveLength(0);

    k.clock.now = T + 60;
    await settleDue(k);
    expect(k.data.settlementCalls).toHaveLength(1); // not due again yet
  });

  it("waits once on a cross-check mismatch, then escalates with a reason", async () => {
    const k = await kit(START);
    const ladder = await openLadder(k);
    k.pythPrice = null; // no Pyth samples: the backup pool cross-checks
    k.data.settlement = priceSettlement(150, { backup: 140 });
    k.clock.now = T + 10;
    await settleDue(k);
    expect(await getLadder(k.db, ladder.id)).toMatchObject({
      status: "settling",
      crossCheckWaited: true,
    });

    k.clock.now = T + 10 + 600;
    await settleDue(k);
    expect(await getLadder(k.db, ladder.id)).toMatchObject({
      status: "review",
      reviewReason: "cross-check-mismatch",
    });
    expect(k.chain.resolveCalls).toHaveLength(0);
  });

  it("retries shortly when the chain clock hasn't passed the close", async () => {
    const k = await kit(START);
    const ladder = await openLadder(k);
    k.data.settlement = priceSettlement(150);
    k.chain.notExpiredTimes = 1;
    k.clock.now = T + 5;
    await settleDue(k);
    expect((await getLadder(k.db, ladder.id))?.nextCheckAt?.getTime()).toBe((T + 20) * 1000);

    k.clock.now = T + 20;
    await settleDue(k);
    expect((await getLadder(k.db, ladder.id))?.status).toBe("settled");
  });

  it("finishes a crashed settlement with the value it first decided (edge case 7)", async () => {
    const k = await kit(START);
    const ladder = await openLadder(k);
    const first = ladder.rungs[3]?.strikeUsd as number;
    k.data.settlement = priceSettlement(first + 0.01);
    k.chain.failResolveAfter = 2;
    k.clock.now = T + 10;
    await settleDue(k);
    expect((await getLadder(k.db, ladder.id))?.rungs.filter((r) => r.outcome)).toHaveLength(2);

    // New data arrives before the retry; it must not change any outcome.
    k.data.settlement = priceSettlement((ladder.rungs[0]?.strikeUsd as number) - 1);
    k.clock.now = T + 70;
    await settleDue(k);

    const settled = await getLadder(k.db, ladder.id);
    expect(settled?.status).toBe("settled");
    expect(settled?.rungs.map((r) => r.outcome)).toEqual(
      settled?.rungs.map((r) => (first + 0.01 > r.strikeUsd ? "YES" : "NO")),
    );
    expect(k.data.settlementCalls).toHaveLength(1);
    expect(new Set(k.chain.resolveCalls.map((c) => c.marketAddress)).size).toBe(6);
  });
});

describe("Pyth sampling", () => {
  it("samples only minute ends inside the settlement window", async () => {
    const k = await kit(START);
    const ladder = await openLadder(k);
    for (const t of [T - 300, T - 240, T, T + 60]) {
      k.clock.now = t - 3;
      await samplePyth(k, t);
    }
    const samples = await pythSamplesFor(k.db, ladder.id, new Date(0), new Date((T + 3600) * 1000));
    expect(samples.map((s) => s.sampleTime.getTime() / 1000)).toEqual([T - 240, T]);
  });

  it("ignores a stale price", async () => {
    const k = await kit(START);
    const ladder = await openLadder(k);
    k.pythPrice = { value: 150, publishLag: 120 };
    k.clock.now = T - 3;
    expect(await samplePyth(k, T)).toBe(0);
    expect(await pythSamplesFor(k.db, ladder.id, new Date(0), new Date(T * 1000))).toHaveLength(0);
  });
});

describe("snapshots", () => {
  it("stores the pool price and every rung's YES price once per interval", async () => {
    const k = await kit(START);
    const ladder = await openLadder(k);
    await takeSnapshots(k);
    await takeSnapshots(k);
    const { snapshotsFor } = await import("@prelist/db");
    const rows = await snapshotsFor(k.db, ladder.id, "pool");
    expect(rows).toHaveLength(1);
    expect(rows[0]?.valueUsd).toBe(150);
    expect(rows[0]?.rungYesPrices).toHaveLength(6);
  });
});

describe("scheduler", () => {
  it("runs each slot once and never overlaps a job", async () => {
    let clock = Date.UTC(2026, 11, 10, 15, 0, 4) / 1000;
    const runs: number[] = [];
    const scheduler = new Scheduler(quietLogger, () => clock).add({
      name: "settle",
      due: everyMinute(5, 30),
      run: async (now) => {
        runs.push(now);
      },
    });
    await Promise.all(scheduler.tick()); // second 4: not due
    clock += 1;
    await Promise.all(scheduler.tick()); // second 5: runs
    clock += 1;
    await Promise.all(scheduler.tick()); // same minute: skipped
    clock += 60;
    await Promise.all(scheduler.tick()); // next minute: runs
    expect(runs).toHaveLength(2);
    expect(scheduler.status.settle?.lastError).toBeNull();
  });

  it("keys Pyth sampling by the minute about to end", () => {
    const due = beforeMinuteEnd(4);
    expect(due(T - 5)).toBeNull();
    expect(due(T - 3)).toBe(String(T));
    expect(everyMinutes(5, 20, 50)(T + 20)).toBe(String(T / 60));
    expect(everyMinutes(5, 20, 50)(T + 80)).toBeNull();
  });
});

describe("server", () => {
  it("reports health, and turns unhealthy when a ladder is overdue", async () => {
    const k = await kit(START);
    await openLadder(k);
    const app = createServer(k, new Scheduler(quietLogger), "x".repeat(32));

    const ok = await app.request("/health");
    expect(ok.status).toBe(200);
    expect(await ok.json()).toMatchObject({ ok: true, ladders: { open: 1, overdue: [] } });

    k.clock.now = T + 16 * 60;
    const overdue = await app.request("/health");
    expect(overdue.status).toBe(503);
  });

  it("protects the admin endpoint", async () => {
    const k = await kit(START);
    const token = "t".repeat(32);
    const app = createServer(k, new Scheduler(quietLogger), token);
    const body = JSON.stringify({
      symbol: "SOL",
      mint: SOL_ASSET.mint,
      settleTime: new Date(T * 1000).toISOString(),
    });

    const denied = await app.request("/admin/ladders", { method: "POST", body });
    expect(denied.status).toBe(401);

    const created = await app.request("/admin/ladders", {
      method: "POST",
      body,
      headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
    });
    expect(created.status).toBe(201);
    expect(await created.json()).toHaveProperty("ladderId");

    const disabled = createServer(k, new Scheduler(quietLogger));
    expect((await disabled.request("/admin/ladders", { method: "POST", body })).status).toBe(404);
  });
});
