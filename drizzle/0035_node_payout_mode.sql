CREATE TABLE "academy_node"."settings" (
	"key" varchar(40) PRIMARY KEY NOT NULL,
	"value" varchar(200) NOT NULL,
	"updated_by" uuid,
	"updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "academy_node"."bonus_claims" ADD COLUMN "source" varchar(6) DEFAULT 'MANUAL' NOT NULL;--> statement-breakpoint
ALTER TABLE "academy_node"."bonus_claims" ADD COLUMN "business_date" date;--> statement-breakpoint
ALTER TABLE "academy_node"."settings" ADD CONSTRAINT "settings_updated_by_users_id_fk" FOREIGN KEY ("updated_by") REFERENCES "academy"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "node_bonus_claims_auto_day_uq" ON "academy_node"."bonus_claims" USING btree ("user_id","business_date") WHERE "academy_node"."bonus_claims"."source" = 'AUTO' and "academy_node"."bonus_claims"."status" <> 'FAILED';