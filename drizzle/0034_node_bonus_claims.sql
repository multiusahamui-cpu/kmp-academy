CREATE TABLE "academy_node"."bonus_claims" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"amount" bigint NOT NULL,
	"status" varchar(10) DEFAULT 'PENDING' NOT NULL,
	"bridge_tx_id" varchar(64),
	"fail_reason" text,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"settled_at" timestamp,
	CONSTRAINT "node_bonus_claims_amount_ck" CHECK ("academy_node"."bonus_claims"."amount" > 0),
	CONSTRAINT "node_bonus_claims_status_ck" CHECK ("academy_node"."bonus_claims"."status" in ('PENDING', 'PAID', 'FAILED'))
);
--> statement-breakpoint
ALTER TABLE "academy_node"."bonus_claims" ADD CONSTRAINT "bonus_claims_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "academy"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "node_bonus_claims_user_idx" ON "academy_node"."bonus_claims" USING btree ("user_id","created_at");--> statement-breakpoint
CREATE INDEX "node_bonus_claims_status_idx" ON "academy_node"."bonus_claims" USING btree ("status","created_at");