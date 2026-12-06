/**
 * Creates a launch ladder from a launch plan file (market rules 3.2, 5.2, 7):
 *   pnpm --filter @prelist/keeper create-launch-ladder -- --plan launches/garden.json
 * The plan names the token, its announced launch time with a source, the median and spread
 * with how they were fitted, and the budget. The running keeper settles it with no human action.
 */
import { readFileSync } from "node:fs";
import { parseArgs } from "node:util";
import { z } from "zod";
import { loadConfig } from "../src/config";
import { createLaunchLadder } from "../src/jobs/create";
import { createDeps } from "../src/runtime";

const plan = z.object({
  symbol: z.string().min(1).max(12),
  mint: z.string().min(32).max(44),
  /** ISO time with an explicit offset, e.g. "2026-12-11T19:00:00Z". */
  launchTime: z.iso.datetime({ offset: true }),
  launchSource: z.url(),
  median: z.number().positive(),
  spread: z.number().positive(),
  basis: z.object({
    saleFdvUsd: z.number().positive().nullable(),
    spreadSource: z.string().min(1),
    comps: z.number().int().nonnegative(),
    compRatios: z.array(z.object({ name: z.string(), ratio: z.number().positive() })).optional(),
  }),
  budgetUsdc: z.number().positive(),
  title: z.string().optional(),
});

const { values } = parseArgs({
  // pnpm 11 forwards the "--" separator itself.
  args: process.argv.slice(2).filter((arg) => arg !== "--"),
  options: { plan: { type: "string" } },
});
if (!values.plan) throw new Error("pass --plan <file.json>");

const input = plan.parse(JSON.parse(readFileSync(values.plan, "utf8")));
const deps = createDeps(loadConfig());
const ladderId = await createLaunchLadder(deps, {
  ...input,
  launchTime: Math.floor(Date.parse(input.launchTime) / 1000),
});
console.log(JSON.stringify({ ladderId }));
