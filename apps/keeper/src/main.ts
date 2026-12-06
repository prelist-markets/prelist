import { serve } from "@hono/node-server";
import { loadConfig } from "./config";
import { ensureDailyLadders, ensureWeeklyLadders, resumeCreating } from "./jobs/create";
import { samplePyth } from "./jobs/sample";
import { settleDue } from "./jobs/settle";
import { takeSnapshots } from "./jobs/snapshot";
import { createDeps, jsonLogger as log } from "./runtime";
import { beforeMinuteEnd, everyMinute, everyMinutes, Scheduler } from "./scheduler";
import { createServer } from "./server";

const config = loadConfig();
const deps = createDeps(config);

const scheduler = new Scheduler(log)
  // Pyth prices for the minute about to end (market rules 4.3).
  .add({
    name: "sample",
    due: beforeMinuteEnd(4),
    run: (now) => samplePyth(deps, (Math.floor(now / 60) + 1) * 60).then(() => {}),
  })
  // A few seconds into each minute, so the minute that just closed has its candle.
  .add({ name: "settle", due: everyMinute(5, 30), run: () => settleDue(deps) })
  .add({ name: "snapshot", due: everyMinutes(5, 20, 50), run: () => takeSnapshots(deps) })
  .add({
    name: "create",
    due: everyMinutes(5, 35, 55),
    run: async () => {
      await resumeCreating(deps);
      if (!config.AUTO_CREATE) return;
      // Weekly first: on Thursdays the next daily close is that Friday's, which it already covers.
      await ensureWeeklyLadders(deps, config.assets, config.LADDER_BUDGET_USDC);
      await ensureDailyLadders(deps, config.assets, config.LADDER_BUDGET_USDC);
    },
  });

const app = createServer(deps, scheduler, config.ADMIN_TOKEN);
const server = serve({ fetch: app.fetch, port: config.PORT });
scheduler.start();
log.info("keeper started", {
  authority: deps.chain.authority,
  port: config.PORT,
  autoCreate: config.AUTO_CREATE,
  admin: Boolean(config.ADMIN_TOKEN),
});

function shutdown(signal: string) {
  log.info("keeper stopping", { signal });
  scheduler.stop();
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(0), 10_000).unref();
}
process.on("SIGTERM", () => shutdown("SIGTERM"));
process.on("SIGINT", () => shutdown("SIGINT"));
