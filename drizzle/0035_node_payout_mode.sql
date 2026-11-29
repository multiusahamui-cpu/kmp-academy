ALTER TABLE "academy_node"."accounts" ADD COLUMN "payout_mode" varchar(6) DEFAULT 'MANUAL' NOT NULL;--> statement-breakpoint
ALTER TABLE "academy_node"."bonus_claims" ADD COLUMN "source" varchar(6) DEFAULT 'MANUAL' NOT NULL;--> statement-breakpoint
ALTER TABLE "academy_node"."bonus_claims" ADD COLUMN "business_date" date;--> statement-breakpoint
CREATE UNIQUE INDEX "node_bonus_claims_auto_day_uq" ON "academy_node"."bonus_claims" USING btree ("user_id","business_date") WHERE "academy_node"."bonus_claims"."source" = 'AUTO' and "academy_node"."bonus_claims"."status" <> 'FAILED';