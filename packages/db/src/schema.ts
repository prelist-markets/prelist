import { sql } from "drizzle-orm";
import {
  bigint,
  boolean,
  check,
  doublePrecision,
  index,
  integer,
  jsonb,
  pgEnum,
  pgTable,
  text,
  timestamp,
  unique,
  uuid,
} from "drizzle-orm/pg-core";

export const ladderKind = pgEnum("ladder_kind", ["price", "launch"]);

/**
 * creating: rungs are being created on chain (resumable after a restart)
 * open: trading until settle_time
 * settling: past settle_time, the keeper is applying the settlement rules
 * settled: every rung resolved and evidence stored
 * review: the rules escalated to manual review
 */
export const ladderStatus = pgEnum("ladder_status", [
  "creating",
  "open",
  "settling",
  "settled",
  "review",
]);

export const outcome = pgEnum("outcome", ["YES", "NO"]);

const timestamps = {
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .notNull()
    .defaultNow()
    .$onUpdate(() => new Date()),
};

export const ladders = pgTable(
  "ladders",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    kind: ladderKind("kind").notNull(),
    title: text("title").notNull(),
    assetSymbol: text("asset_symbol").notNull(),
    /** Solana mainnet mint the ladder prices; markets themselves live on devnet. */
    tokenMint: text("token_mint").notNull(),
    /** Named when a price ladder opens; a launch ladder's is chosen at settlement. */
    referencePool: text("reference_pool"),
    /** Pyth feed id (hex) used as the cross-check, when the asset has one. */
    pythFeedId: text("pyth_feed_id"),
    settleTime: timestamp("settle_time", { withTimezone: true }).notNull(),
    ruleVersion: integer("rule_version").notNull(),
    status: ladderStatus("status").notNull().default("creating"),
    /** Inputs to the starting odds (spot, sigma, years, or comps fit), shown on the ladder page. */
    model: jsonb("model").$type<Record<string, unknown>>().notNull(),
    /** When the keeper should next run settlement for this ladder. */
    nextCheckAt: timestamp("next_check_at", { withTimezone: true }),
    /** The cross-check already waited once, so the next mismatch escalates (market rules 4.3). */
    crossCheckWaited: boolean("cross_check_waited").notNull().default(false),
    /** Why the rules escalated to manual review, published on the ladder page. */
    reviewReason: text("review_reason"),
    /**
     * The settlement decision and evidence draft, saved once before any rung
     * is resolved, so a restarted job resolves every rung against the same value.
     */
    settlement: jsonb("settlement").$type<Record<string, unknown>>(),
    ...timestamps,
  },
  (t) => [
    index("ladders_status_settle_idx").on(t.status, t.settleTime),
    check("ladders_price_has_pool", sql`${t.kind} <> 'price' or ${t.referencePool} is not null`),
  ],
);

export const rungs = pgTable(
  "rungs",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    ladderId: uuid("ladder_id")
      .notNull()
      .references(() => ladders.id, { onDelete: "cascade" }),
    index: integer("index").notNull(),
    strikeUsd: doublePrecision("strike_usd").notNull(),
    initialPriceBps: integer("initial_price_bps").notNull(),
    /** First deposit in test USDC base units (6 decimals). */
    liquidityUsdc: bigint("liquidity_usdc", { mode: "bigint" }).notNull(),
    marketAddress: text("market_address").notNull().unique(),
    marketId: bigint("market_id", { mode: "number" }).notNull(),
    createSignature: text("create_signature").notNull(),
    outcome: outcome("outcome"),
    resolveSignature: text("resolve_signature"),
    resolvedAt: timestamp("resolved_at", { withTimezone: true }),
    ...timestamps,
  },
  (t) => [
    unique("rungs_ladder_index_key").on(t.ladderId, t.index),
    check("rungs_initial_price_bps_range", sql`${t.initialPriceBps} between 100 and 9900`),
    check(
      "rungs_resolution_complete",
      sql`(${t.outcome} is null) = (${t.resolveSignature} is null)`,
    ),
  ],
);

/** Periodic reference values and rung prices, for charts, calibration and audit. */
export const snapshots = pgTable(
  "snapshots",
  {
    id: bigint("id", { mode: "number" }).primaryKey().generatedAlwaysAsIdentity(),
    ladderId: uuid("ladder_id")
      .notNull()
      .references(() => ladders.id, { onDelete: "cascade" }),
    takenAt: timestamp("taken_at", { withTimezone: true }).notNull(),
    valueUsd: doublePrecision("value_usd"),
    source: text("source").notNull(),
    /** Marginal YES price per rung index, 0–1. */
    rungYesPrices: jsonb("rung_yes_prices").$type<number[]>(),
  },
  (t) => [unique("snapshots_ladder_time_source_key").on(t.ladderId, t.takenAt, t.source)],
);

/**
 * Pyth on-chain prices sampled at the end of each settlement grid minute
 * (market rules 4.3). The account keeps only its latest price, so samples
 * must be taken live and stored.
 */
export const pythSamples = pgTable(
  "pyth_samples",
  {
    id: bigint("id", { mode: "number" }).primaryKey().generatedAlwaysAsIdentity(),
    ladderId: uuid("ladder_id")
      .notNull()
      .references(() => ladders.id, { onDelete: "cascade" }),
    /** The grid minute end this sample stands for. */
    sampleTime: timestamp("sample_time", { withTimezone: true }).notNull(),
    feedId: text("feed_id").notNull(),
    account: text("account").notNull(),
    priceUsd: doublePrecision("price_usd").notNull(),
    confUsd: doublePrecision("conf_usd").notNull(),
    publishTime: timestamp("publish_time", { withTimezone: true }).notNull(),
    postedSlot: bigint("posted_slot", { mode: "number" }).notNull(),
  },
  (t) => [unique("pyth_samples_ladder_time_key").on(t.ladderId, t.sampleTime)],
);

/** The published record of a settlement (market rules 9). One per ladder. */
export const evidence = pgTable("evidence", {
  id: uuid("id").primaryKey().defaultRandom(),
  ladderId: uuid("ladder_id")
    .notNull()
    .unique()
    .references(() => ladders.id, { onDelete: "cascade" }),
  payload: jsonb("payload").$type<Record<string, unknown>>().notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const fillKind = pgEnum("fill_kind", ["buy", "sell", "claim"]);

/**
 * A wallet's trades and claims made through Prelist, read from the confirmed transaction's token
 * balance changes. Positions come from the chain; this only adds what was paid and received.
 */
export const fills = pgTable(
  "fills",
  {
    id: bigint("id", { mode: "number" }).primaryKey().generatedAlwaysAsIdentity(),
    signature: text("signature").notNull(),
    wallet: text("wallet").notNull(),
    ladderId: uuid("ladder_id")
      .notNull()
      .references(() => ladders.id, { onDelete: "cascade" }),
    rungIndex: integer("rung_index").notNull(),
    kind: fillKind("kind").notNull(),
    /** The side bought or sold, or the winning side claimed. */
    side: outcome("side").notNull(),
    /** Test USDC base units: paid for a buy, received for a sale or a claim. */
    usdc: bigint("usdc", { mode: "bigint" }).notNull(),
    /** Share base units: received for a buy, given up for a sale or a claim. */
    shares: bigint("shares", { mode: "bigint" }).notNull(),
    blockTime: timestamp("block_time", { withTimezone: true }).notNull(),
  },
  (t) => [
    unique("fills_signature_rung_key").on(t.signature, t.ladderId, t.rungIndex),
    index("fills_wallet_idx").on(t.wallet),
    check("fills_amounts_non_negative", sql`${t.usdc} >= 0 and ${t.shares} >= 0`),
  ],
);

export type Ladder = typeof ladders.$inferSelect;
export type NewLadder = typeof ladders.$inferInsert;
export type Rung = typeof rungs.$inferSelect;
export type NewRung = typeof rungs.$inferInsert;
export type Snapshot = typeof snapshots.$inferSelect;
export type PythSample = typeof pythSamples.$inferSelect;
export type Evidence = typeof evidence.$inferSelect;
export type Fill = typeof fills.$inferSelect;
export type NewFill = typeof fills.$inferInsert;
