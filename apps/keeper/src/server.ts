import { timingSafeEqual } from "node:crypto";
import { nextDailySettlement } from "@prelist/core";
import { listLadders, ping } from "@prelist/db";
import { Hono } from "hono";
import { z } from "zod";
import { createPriceLadder } from "./jobs/create";
import type { Deps } from "./ports";
import type { Scheduler } from "./scheduler";

/** A ladder still unsettled this long after its close needs attention (architecture: health job). */
const OVERDUE_SECONDS = 15 * 60;

const createBody = z.object({
  symbol: z.string().min(1).max(12),
  mint: z.string().min(32).max(44),
  pythFeedId: z
    .string()
    .regex(/^(0x)?[0-9a-fA-F]{64}$/)
    .nullable()
    .default(null),
  /** ISO time of the close; defaults to the next daily close. Test ladders may use any whole minute. */
  settleTime: z.iso.datetime().optional(),
  budgetUsdc: z.number().positive().max(10_000).default(120),
  title: z.string().max(80).optional(),
});

export function createServer(deps: Deps, scheduler: Scheduler, adminToken?: string) {
  const app = new Hono();

  app.get("/health", async (c) => {
    const now = deps.now();
    let database = "ok";
    try {
      await ping(deps.db);
    } catch (err) {
      database = String(err);
    }
    const ladders =
      database === "ok"
        ? await listLadders(deps.db, ["creating", "open", "settling", "review"])
        : [];
    const overdue = ladders
      .filter((l) => l.status !== "review" && l.settleTime.getTime() / 1000 < now - OVERDUE_SECONDS)
      .map((l) => l.id);
    const healthy = database === "ok" && overdue.length === 0;
    return c.json(
      {
        ok: healthy,
        now: new Date(now * 1000).toISOString(),
        authority: deps.chain.authority,
        database,
        ladders: {
          creating: ladders.filter((l) => l.status === "creating").length,
          open: ladders.filter((l) => l.status === "open").length,
          settling: ladders.filter((l) => l.status === "settling").length,
          review: ladders.filter((l) => l.status === "review").map((l) => l.id),
          overdue,
        },
        jobs: scheduler.status,
      },
      healthy ? 200 : 503,
    );
  });

  app.post("/admin/ladders", async (c) => {
    if (!adminToken) return c.json({ error: "admin disabled" }, 404);
    const header = c.req.header("authorization") ?? "";
    const expected = Buffer.from(`Bearer ${adminToken}`);
    const given = Buffer.from(header);
    if (given.length !== expected.length || !timingSafeEqual(given, expected)) {
      return c.json({ error: "unauthorized" }, 401);
    }
    const parsed = createBody.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return c.json({ error: parsed.error.issues }, 400);
    const body = parsed.data;
    const settleTime = body.settleTime
      ? Math.floor(Date.parse(body.settleTime) / 1000)
      : nextDailySettlement(deps.now());
    try {
      const ladderId = await createPriceLadder(deps, {
        asset: {
          symbol: body.symbol,
          mint: body.mint,
          pythFeedId: body.pythFeedId?.replace(/^0x/, "").toLowerCase() ?? null,
        },
        settleTime,
        budgetUsdc: body.budgetUsdc,
        ...(body.title ? { title: body.title } : {}),
      });
      return c.json({ ladderId }, 201);
    } catch (err) {
      deps.log.error("admin create failed", { error: String(err) });
      return c.json({ error: String(err) }, 422);
    }
  });

  return app;
}
