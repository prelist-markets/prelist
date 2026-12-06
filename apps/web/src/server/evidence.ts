import "server-only";
import { getEvidence, listLadders } from "@prelist/db";
import { z } from "zod";
import { memo } from "./cache";
import { getDb } from "./clients";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const candle = z.object({ time: z.number(), close: z.number() });

/** The evidence record the keeper publishes (market rules 9). Unknown fields pass through. */
const record = z.object({
  ladderId: z.string(),
  ruleVersion: z.string(),
  settleTime: z.string(),
  decidedAt: z.string().nullish(),
  value: z
    .object({
      usd: z.number(),
      method: z.string(),
      source: z.string().nullish(),
      twapUsd: z.number().nullish(),
      coverage: z.number().nullish(),
    })
    .nullable(),
  allNoReason: z.string().nullish(),
  inputs: z.object({
    pool: z.string().nullish(),
    candles: z.array(candle).default([]),
    backupPool: z.string().nullish(),
    /** Rules version 2 on: the token each pool's candles are priced in. */
    referenceQuote: z.string().nullish(),
    backupQuote: z.string().nullish(),
    solUsdPool: z.string().nullish(),
    backupCandles: z.array(candle).default([]),
    poolLiquidityUsd: z.number().nullish(),
    totalSupply: z.union([z.number(), z.string()]).nullish(),
    pythSamples: z
      .array(
        z.object({ sampleTime: z.string(), priceUsd: z.number(), account: z.string().nullish() }),
      )
      .default([]),
  }),
  sources: z
    .array(
      z.object({ endpoint: z.string(), fetchedAt: z.string(), params: z.unknown().optional() }),
    )
    .default([]),
  checks: z.object({
    crossCheckSource: z.string().nullish(),
    crossCheckPriceUsd: z.number().nullish(),
    crossCheckDiffPct: z.number().nullish(),
    fallback: z.string().nullish(),
    manualReview: z.boolean().nullish(),
    dataErrors: z.array(z.unknown()).default([]),
  }),
  rungs: z
    .array(
      z.object({
        index: z.number(),
        strike: z.number(),
        market: z.string().nullish(),
        outcome: z.enum(["YES", "NO"]).nullable(),
        signature: z.string().nullable(),
      }),
    )
    .default([]),
});

export type EvidenceRecord = z.infer<typeof record>;

export interface EvidenceView {
  record: EvidenceRecord;
  /** The raw stored payload, published as is. */
  raw: Record<string, unknown>;
  publishedAt: string;
}

export const getEvidenceView = memo(
  30_000,
  (id: string) => id,
  async (id: string): Promise<EvidenceView | null> => {
    if (!UUID.test(id)) return null;
    const row = await getEvidence(getDb(), id);
    if (!row) return null;
    const parsed = record.safeParse(row.payload);
    if (!parsed.success) {
      console.error("evidence record does not parse", id, parsed.error.issues[0]);
      return null;
    }
    return { record: parsed.data, raw: row.payload, publishedAt: row.createdAt.toISOString() };
  },
);

/** Settled ladders, newest first, for the evidence index. */
export const listSettled = memo(
  15_000,
  () => "settled",
  async () => (await listLadders(getDb(), ["settled", "review"])).reverse(),
);

/** Minute length of the TWAP window from a method name such as "twap-5m". */
export function windowMinutes(method: string): number | null {
  const match = /^twap-(\d+)m/.exec(method);
  return match ? Number(match[1]) : null;
}

/** One minute of the settlement window: each source's close, or null when it didn't trade. */
export interface WindowMinute {
  time: number;
  reference: number | null;
  backup: number | null;
  pyth: number | null;
}

/** The window's minutes in order, with each source's close for that minute. */
export function windowRows(record: EvidenceRecord, minutes: number): WindowMinute[] {
  const end = Date.parse(record.settleTime) / 1_000;
  const start = end - minutes * 60;
  const reference = new Map(record.inputs.candles.map((c) => [c.time, c.close]));
  const backup = new Map(record.inputs.backupCandles.map((c) => [c.time, c.close]));
  // A Pyth sample is taken at the end of its grid minute.
  const pyth = new Map(
    record.inputs.pythSamples.map((s) => [Date.parse(s.sampleTime) / 1_000 - 60, s.priceUsd]),
  );
  const rows: WindowMinute[] = [];
  for (let time = start; time < end; time += 60) {
    rows.push({
      time,
      reference: reference.get(time) ?? null,
      backup: backup.get(time) ?? null,
      pyth: pyth.get(time) ?? null,
    });
  }
  return rows;
}
