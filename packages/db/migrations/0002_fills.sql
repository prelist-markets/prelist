CREATE TYPE "public"."fill_kind" AS ENUM('buy', 'claim');--> statement-breakpoint
CREATE TABLE "fills" (
	"id" bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "fills_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"signature" text NOT NULL,
	"wallet" text NOT NULL,
	"ladder_id" uuid NOT NULL,
	"rung_index" integer NOT NULL,
	"kind" "fill_kind" NOT NULL,
	"side" "outcome" NOT NULL,
	"usdc" bigint NOT NULL,
	"shares" bigint NOT NULL,
	"block_time" timestamp with time zone NOT NULL,
	CONSTRAINT "fills_signature_rung_key" UNIQUE("signature","ladder_id","rung_index"),
	CONSTRAINT "fills_amounts_non_negative" CHECK ("fills"."usdc" >= 0 and "fills"."shares" >= 0)
);
--> statement-breakpoint
ALTER TABLE "fills" ADD CONSTRAINT "fills_ladder_id_ladders_id_fk" FOREIGN KEY ("ladder_id") REFERENCES "public"."ladders"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "fills_wallet_idx" ON "fills" USING btree ("wallet");