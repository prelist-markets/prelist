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
