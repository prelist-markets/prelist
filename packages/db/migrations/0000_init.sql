CREATE TYPE "public"."ladder_kind" AS ENUM('price', 'launch');--> statement-breakpoint
CREATE TYPE "public"."ladder_status" AS ENUM('creating', 'open', 'settling', 'settled', 'review');--> statement-breakpoint
CREATE TYPE "public"."outcome" AS ENUM('YES', 'NO');--> statement-breakpoint
CREATE TABLE "evidence" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"ladder_id" uuid NOT NULL,
	"payload" jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "evidence_ladder_id_unique" UNIQUE("ladder_id")
);
--> statement-breakpoint
CREATE TABLE "ladders" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"kind" "ladder_kind" NOT NULL,
	"title" text NOT NULL,
	"asset_symbol" text NOT NULL,
	"token_mint" text NOT NULL,
	"reference_pool" text,
	"pyth_feed_id" text,
	"settle_time" timestamp with time zone NOT NULL,
	"rule_version" integer NOT NULL,
	"status" "ladder_status" DEFAULT 'creating' NOT NULL,
	"model" jsonb NOT NULL,
	"next_check_at" timestamp with time zone,
	"cross_check_waited" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "ladders_price_has_pool" CHECK ("ladders"."kind" <> 'price' or "ladders"."reference_pool" is not null)
);
--> statement-breakpoint
CREATE TABLE "pyth_samples" (
	"id" bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "pyth_samples_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"ladder_id" uuid NOT NULL,
	"sample_time" timestamp with time zone NOT NULL,
	"feed_id" text NOT NULL,
	"account" text NOT NULL,
	"price_usd" double precision NOT NULL,
	"conf_usd" double precision NOT NULL,
	"publish_time" timestamp with time zone NOT NULL,
	"posted_slot" bigint NOT NULL,
	CONSTRAINT "pyth_samples_ladder_time_key" UNIQUE("ladder_id","sample_time")
);
--> statement-breakpoint
CREATE TABLE "rungs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"ladder_id" uuid NOT NULL,
	"index" integer NOT NULL,
	"strike_usd" double precision NOT NULL,
	"initial_price_bps" integer NOT NULL,
	"liquidity_usdc" bigint NOT NULL,
	"market_address" text NOT NULL,
	"market_id" bigint NOT NULL,
	"create_signature" text NOT NULL,
	"outcome" "outcome",
	"resolve_signature" text,
	"resolved_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "rungs_market_address_unique" UNIQUE("market_address"),
	CONSTRAINT "rungs_ladder_index_key" UNIQUE("ladder_id","index"),
	CONSTRAINT "rungs_initial_price_bps_range" CHECK ("rungs"."initial_price_bps" between 100 and 9900),
	CONSTRAINT "rungs_resolution_complete" CHECK (("rungs"."outcome" is null) = ("rungs"."resolve_signature" is null))
);
--> statement-breakpoint
CREATE TABLE "snapshots" (
	"id" bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "snapshots_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"ladder_id" uuid NOT NULL,
	"taken_at" timestamp with time zone NOT NULL,
	"value_usd" double precision,
	"source" text NOT NULL,
	"rung_yes_prices" jsonb,
	CONSTRAINT "snapshots_ladder_time_source_key" UNIQUE("ladder_id","taken_at","source")
);
--> statement-breakpoint
ALTER TABLE "evidence" ADD CONSTRAINT "evidence_ladder_id_ladders_id_fk" FOREIGN KEY ("ladder_id") REFERENCES "public"."ladders"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pyth_samples" ADD CONSTRAINT "pyth_samples_ladder_id_ladders_id_fk" FOREIGN KEY ("ladder_id") REFERENCES "public"."ladders"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "rungs" ADD CONSTRAINT "rungs_ladder_id_ladders_id_fk" FOREIGN KEY ("ladder_id") REFERENCES "public"."ladders"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "snapshots" ADD CONSTRAINT "snapshots_ladder_id_ladders_id_fk" FOREIGN KEY ("ladder_id") REFERENCES "public"."ladders"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "ladders_status_settle_idx" ON "ladders" USING btree ("status","settle_time");