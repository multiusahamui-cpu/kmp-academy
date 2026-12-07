ALTER TYPE "academy"."course_type" ADD VALUE 'EBOOK';--> statement-breakpoint
CREATE TABLE "academy_node"."escrow_ledger" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"kind" varchar(8) NOT NULL,
	"amount" bigint NOT NULL,
	"enrollment_id" uuid,
	"user_id" uuid,
	"reference" varchar(100),
	"note" text,
	"created_by" uuid,
	"idempotency_key" varchar(150) NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "escrow_ledger_idempotency_key_unique" UNIQUE("idempotency_key"),
	CONSTRAINT "node_escrow_amount_ck" CHECK ("academy_node"."escrow_ledger"."amount" > 0),
	CONSTRAINT "node_escrow_kind_ck" CHECK (("academy_node"."escrow_ledger"."kind" = 'ACCRUE' and "academy_node"."escrow_ledger"."enrollment_id" is not null) or ("academy_node"."escrow_ledger"."kind" = 'DEPOSIT' and "academy_node"."escrow_ledger"."enrollment_id" is null))
);
--> statement-breakpoint
CREATE TABLE "academy_node"."reward_ledger" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"kind" varchar(8) NOT NULL,
	"points_delta" integer DEFAULT 0 NOT NULL,
	"nodes_delta" integer DEFAULT 0 NOT NULL,
	"source_id" uuid,
	"idempotency_key" varchar(150) NOT NULL,
	"note" text,
	"created_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "reward_ledger_idempotency_key_unique" UNIQUE("idempotency_key"),
	CONSTRAINT "node_reward_kind_ck" CHECK (("academy_node"."reward_ledger"."kind" = 'EBOOK' and "academy_node"."reward_ledger"."points_delta" > 0 and "academy_node"."reward_ledger"."nodes_delta" = 0)
    or ("academy_node"."reward_ledger"."kind" = 'REDEEM' and "academy_node"."reward_ledger"."points_delta" < 0 and "academy_node"."reward_ledger"."nodes_delta" > 0)
    or ("academy_node"."reward_ledger"."kind" = 'JOIN' and "academy_node"."reward_ledger"."points_delta" = 0 and "academy_node"."reward_ledger"."nodes_delta" < 0))
);
--> statement-breakpoint
ALTER TABLE "academy_node"."node_lots" ALTER COLUMN "topup_order_id" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "academy"."enrollments" ADD COLUMN "escrow_share" integer;--> statement-breakpoint
ALTER TABLE "academy_node"."node_lots" ADD COLUMN "source" varchar(8) DEFAULT 'TOPUP' NOT NULL;--> statement-breakpoint
ALTER TABLE "academy_node"."escrow_ledger" ADD CONSTRAINT "escrow_ledger_enrollment_id_enrollments_id_fk" FOREIGN KEY ("enrollment_id") REFERENCES "academy"."enrollments"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "academy_node"."escrow_ledger" ADD CONSTRAINT "escrow_ledger_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "academy"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "academy_node"."escrow_ledger" ADD CONSTRAINT "escrow_ledger_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "academy"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "academy_node"."reward_ledger" ADD CONSTRAINT "reward_ledger_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "academy"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "node_escrow_kind_created_idx" ON "academy_node"."escrow_ledger" USING btree ("kind","created_at");--> statement-breakpoint
CREATE INDEX "node_reward_user_created_idx" ON "academy_node"."reward_ledger" USING btree ("user_id","created_at");--> statement-breakpoint
ALTER TABLE "academy_node"."node_lots" ADD CONSTRAINT "node_lots_source_ck" CHECK (("academy_node"."node_lots"."source" = 'TOPUP' and "academy_node"."node_lots"."topup_order_id" is not null) or ("academy_node"."node_lots"."source" = 'JOIN' and "academy_node"."node_lots"."topup_order_id" is null));