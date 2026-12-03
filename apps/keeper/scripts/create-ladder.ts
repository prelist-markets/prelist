/**
 * Creates a price ladder from the command line, e.g. a 1-hour SOL test ladder:
 *   pnpm --filter @prelist/keeper create-ladder -- --minutes 60 --budget 60
 * The running keeper then samples, settles and publishes it with no human action.
 */
import { parseArgs } from "node:util";
import { loadConfig } from "../src/config";
import { createPriceLadder } from "../src/jobs/create";
import { createDeps } from "../src/runtime";

const { values } = parseArgs({
  // pnpm 11 forwards the "--" separator itself.
  args: process.argv.slice(2).filter((arg) => arg !== "--"),
  options: {
    symbol: { type: "string", default: "SOL" },
    minutes: { type: "string", default: "60" },
    budget: { type: "string", default: "60" },
  },
});

const config = loadConfig();
const asset = config.assets.find((a) => a.symbol === values.symbol);
if (!asset) throw new Error(`${values.symbol} is not in AUTO_LADDER_ASSETS`);

const deps = createDeps(config);
const now = deps.now();
const settleTime = Math.ceil((now + Number(values.minutes) * 60) / 60) * 60;
const ladderId = await createPriceLadder(deps, {
  asset,
  settleTime,
  budgetUsdc: Number(values.budget),
  title: `${asset.symbol} test ladder`,
});
console.log(JSON.stringify({ ladderId, settleTime: new Date(settleTime * 1000).toISOString() }));
