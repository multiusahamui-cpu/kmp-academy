CREATE TABLE "academy"."ntk_counters" (
	"kind" varchar(2) NOT NULL,
	"year" integer NOT NULL,
	"last" integer DEFAULT 0 NOT NULL
);
--> statement-breakpoint
CREATE TABLE "academy"."studio_ai_usage" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"project_id" uuid,
	"task" varchar(20) NOT NULL,
	"ok" boolean NOT NULL,
	"prompt_tokens" integer,
	"completion_tokens" integer,
	"created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "academy"."studio_assets" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"project_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"storage_key" text NOT NULL,
	"mime" varchar(40) NOT NULL,
	"bytes" integer NOT NULL,
	"caption" varchar(200),
	"created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "academy"."studio_projects" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"kind" varchar(8) NOT NULL,
	"title" varchar(150) NOT NULL,
	"data" jsonb NOT NULL,
	"course_id" uuid,
	"sent_at" timestamp,
	"pdf_bytes" integer,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "studio_projects_kind_ck" CHECK ("academy"."studio_projects"."kind" in ('EBOOK', 'MANDIRI'))
);
--> statement-breakpoint
CREATE TABLE "academy"."studio_rentals" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"method" varchar(10) NOT NULL,
	"months" integer NOT NULL,
	"amount" bigint DEFAULT 0 NOT NULL,
	"nodes_spent" integer DEFAULT 0 NOT NULL,
	"escrow_released" bigint DEFAULT 0 NOT NULL,
	"period_start" timestamp NOT NULL,
	"period_end" timestamp NOT NULL,
	"payment_order_id" uuid,
	"created_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "studio_rentals_payment_order_id_unique" UNIQUE("payment_order_id"),
	CONSTRAINT "studio_rentals_months_ck" CHECK ("academy"."studio_rentals"."months" between 1 and 12 and "academy"."studio_rentals"."period_end" > "academy"."studio_rentals"."period_start"),
	CONSTRAINT "studio_rentals_pay_ck" CHECK (("academy"."studio_rentals"."method" = 'NODE' and "academy"."studio_rentals"."nodes_spent" > 0 and "academy"."studio_rentals"."amount" = 0 and "academy"."studio_rentals"."payment_order_id" is null)
    or ("academy"."studio_rentals"."method" = 'WALLET' and "academy"."studio_rentals"."amount" > 0 and "academy"."studio_rentals"."nodes_spent" = 0 and "academy"."studio_rentals"."escrow_released" = 0 and "academy"."studio_rentals"."payment_order_id" is null)
    or ("academy"."studio_rentals"."method" in ('VA', 'MANUAL', 'DC_WALLET') and "academy"."studio_rentals"."amount" > 0 and "academy"."studio_rentals"."nodes_spent" = 0 and "academy"."studio_rentals"."escrow_released" = 0 and "academy"."studio_rentals"."payment_order_id" is not null))
);
--> statement-breakpoint
ALTER TABLE "academy_node"."escrow_ledger" DROP CONSTRAINT "node_escrow_kind_ck";--> statement-breakpoint
ALTER TABLE "academy_node"."reward_ledger" DROP CONSTRAINT "node_reward_kind_ck";--> statement-breakpoint
ALTER TABLE "academy"."courses" ADD COLUMN "ntk" varchar(24);--> statement-breakpoint
ALTER TABLE "academy"."payment_orders" ADD COLUMN "studio_months" integer;--> statement-breakpoint
ALTER TABLE "academy"."studio_ai_usage" ADD CONSTRAINT "studio_ai_usage_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "academy"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "academy"."studio_ai_usage" ADD CONSTRAINT "studio_ai_usage_project_id_studio_projects_id_fk" FOREIGN KEY ("project_id") REFERENCES "academy"."studio_projects"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "academy"."studio_assets" ADD CONSTRAINT "studio_assets_project_id_studio_projects_id_fk" FOREIGN KEY ("project_id") REFERENCES "academy"."studio_projects"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "academy"."studio_assets" ADD CONSTRAINT "studio_assets_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "academy"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "academy"."studio_projects" ADD CONSTRAINT "studio_projects_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "academy"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "academy"."studio_projects" ADD CONSTRAINT "studio_projects_course_id_courses_id_fk" FOREIGN KEY ("course_id") REFERENCES "academy"."courses"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "academy"."studio_rentals" ADD CONSTRAINT "studio_rentals_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "academy"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "academy"."studio_rentals" ADD CONSTRAINT "studio_rentals_payment_order_id_payment_orders_id_fk" FOREIGN KEY ("payment_order_id") REFERENCES "academy"."payment_orders"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "ntk_counters_pk" ON "academy"."ntk_counters" USING btree ("kind","year");--> statement-breakpoint
CREATE INDEX "studio_ai_usage_user_idx" ON "academy"."studio_ai_usage" USING btree ("user_id","created_at");--> statement-breakpoint
CREATE INDEX "studio_assets_user_idx" ON "academy"."studio_assets" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "studio_assets_project_idx" ON "academy"."studio_assets" USING btree ("project_id");--> statement-breakpoint
CREATE INDEX "studio_projects_user_idx" ON "academy"."studio_projects" USING btree ("user_id","updated_at");--> statement-breakpoint
CREATE INDEX "studio_rentals_user_end_idx" ON "academy"."studio_rentals" USING btree ("user_id","period_end");--> statement-breakpoint
CREATE UNIQUE INDEX "payment_orders_open_studio_unique" ON "academy"."payment_orders" USING btree ("user_id") WHERE "academy"."payment_orders"."kind" = 'STUDIO' and "academy"."payment_orders"."status" in ('PENDING','VERIFYING','CONFIRMING');--> statement-breakpoint
ALTER TABLE "academy"."courses" ADD CONSTRAINT "courses_ntk_unique" UNIQUE("ntk");--> statement-breakpoint
ALTER TABLE "academy_node"."escrow_ledger" ADD CONSTRAINT "node_escrow_kind_ck" CHECK (("academy_node"."escrow_ledger"."kind" = 'ACCRUE' and "academy_node"."escrow_ledger"."enrollment_id" is not null)
    or ("academy_node"."escrow_ledger"."kind" in ('DEPOSIT', 'WITHDRAW') and "academy_node"."escrow_ledger"."enrollment_id" is null)
    or ("academy_node"."escrow_ledger"."kind" = 'RELEASE' and "academy_node"."escrow_ledger"."enrollment_id" is null and "academy_node"."escrow_ledger"."user_id" is not null));--> statement-breakpoint
ALTER TABLE "academy_node"."reward_ledger" ADD CONSTRAINT "node_reward_kind_ck" CHECK (("academy_node"."reward_ledger"."kind" in ('MANDIRI', 'WORKSHOP', 'EBOOK') and "academy_node"."reward_ledger"."points_delta" > 0 and "academy_node"."reward_ledger"."nodes_delta" = 0)
    or ("academy_node"."reward_ledger"."kind" = 'REDEEM' and "academy_node"."reward_ledger"."points_delta" < 0 and "academy_node"."reward_ledger"."nodes_delta" > 0)
    or ("academy_node"."reward_ledger"."kind" in ('JOIN', 'STUDIO') and "academy_node"."reward_ledger"."points_delta" = 0 and "academy_node"."reward_ledger"."nodes_delta" < 0));--> statement-breakpoint
ALTER TABLE "academy"."payment_orders" ADD CONSTRAINT "payment_orders_studio_months_ck" CHECK (("academy"."payment_orders"."kind" = 'STUDIO') = ("academy"."payment_orders"."studio_months" is not null));