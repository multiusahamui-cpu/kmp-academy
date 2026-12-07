ALTER TABLE "academy_node"."reward_ledger" DROP CONSTRAINT "node_reward_kind_ck";--> statement-breakpoint
ALTER TABLE "academy"."courses" ADD COLUMN "unpublished_at" timestamp;--> statement-breakpoint
ALTER TABLE "academy"."courses" ADD COLUMN "unpublished_by" uuid;--> statement-breakpoint
ALTER TABLE "academy"."courses" ADD CONSTRAINT "courses_unpublished_by_users_id_fk" FOREIGN KEY ("unpublished_by") REFERENCES "academy"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "academy_node"."reward_ledger" ADD CONSTRAINT "node_reward_kind_ck" CHECK (("academy_node"."reward_ledger"."kind" in ('MANDIRI', 'WORKSHOP', 'EBOOK') and "academy_node"."reward_ledger"."points_delta" > 0 and "academy_node"."reward_ledger"."nodes_delta" = 0)
    or ("academy_node"."reward_ledger"."kind" = 'REDEEM' and "academy_node"."reward_ledger"."points_delta" < 0 and "academy_node"."reward_ledger"."nodes_delta" > 0)
    or ("academy_node"."reward_ledger"."kind" = 'JOIN' and "academy_node"."reward_ledger"."points_delta" = 0 and "academy_node"."reward_ledger"."nodes_delta" < 0));