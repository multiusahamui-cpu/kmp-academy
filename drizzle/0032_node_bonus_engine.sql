CREATE TABLE "academy_node"."pairing_runs" (
	"business_date" date PRIMARY KEY NOT NULL,
	"rule_version_id" uuid NOT NULL,
	"members" integer DEFAULT 0 NOT NULL,
	"paid_points" integer DEFAULT 0 NOT NULL,
	"expired_points" integer DEFAULT 0 NOT NULL,
	"total_amount" bigint DEFAULT 0 NOT NULL,
	"processed_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "academy_node"."daily_summaries" ADD COLUMN "left_volume" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "academy_node"."daily_summaries" ADD COLUMN "right_volume" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "academy_node"."daily_summaries" ADD COLUMN "carry_left" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "academy_node"."daily_summaries" ADD COLUMN "carry_right" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "academy_node"."node_lots" ADD COLUMN "bonus_credited_at" timestamp;--> statement-breakpoint
ALTER TABLE "academy_node"."pairing_runs" ADD CONSTRAINT "pairing_runs_rule_version_id_rule_versions_id_fk" FOREIGN KEY ("rule_version_id") REFERENCES "academy_node"."rule_versions"("id") ON DELETE no action ON UPDATE no action;