ALTER TABLE "academy_node"."reward_ledger" DROP CONSTRAINT "node_reward_kind_ck";--> statement-breakpoint
ALTER TABLE "academy"."enrollments" ADD COLUMN "voucher_amount" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "academy"."enrollments" ADD COLUMN "vouchers_used" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "academy_node"."reward_ledger" ADD COLUMN "bought_delta" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "academy"."payment_orders" ADD COLUMN "voucher_count" integer;--> statement-breakpoint
ALTER TABLE "academy"."payment_orders" ADD COLUMN "vouchers_used" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "academy"."payment_orders" ADD COLUMN "voucher_amount" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
CREATE INDEX "node_reward_source_idx" ON "academy_node"."reward_ledger" USING btree ("source_id");--> statement-breakpoint
CREATE UNIQUE INDEX "payment_orders_open_voucher_unique" ON "academy"."payment_orders" USING btree ("user_id") WHERE "academy"."payment_orders"."kind" = 'VOUCHER' and "academy"."payment_orders"."status" in ('PENDING','VERIFYING','CONFIRMING');--> statement-breakpoint
ALTER TABLE "academy_node"."reward_ledger" ADD CONSTRAINT "node_reward_bought_ck" CHECK (("academy_node"."reward_ledger"."kind" = 'BELI' and "academy_node"."reward_ledger"."bought_delta" = "academy_node"."reward_ledger"."nodes_delta")
    or ("academy_node"."reward_ledger"."kind" in ('JOIN', 'STUDIO', 'KURSUS') and "academy_node"."reward_ledger"."bought_delta" between "academy_node"."reward_ledger"."nodes_delta" and 0)
    or ("academy_node"."reward_ledger"."kind" = 'KEMBALI' and "academy_node"."reward_ledger"."bought_delta" between 0 and "academy_node"."reward_ledger"."nodes_delta")
    or ("academy_node"."reward_ledger"."kind" not in ('BELI', 'JOIN', 'STUDIO', 'KURSUS', 'KEMBALI') and "academy_node"."reward_ledger"."bought_delta" = 0));--> statement-breakpoint
ALTER TABLE "academy_node"."reward_ledger" ADD CONSTRAINT "node_reward_kind_ck" CHECK (("academy_node"."reward_ledger"."kind" in ('MANDIRI', 'WORKSHOP', 'EBOOK') and "academy_node"."reward_ledger"."points_delta" > 0 and "academy_node"."reward_ledger"."nodes_delta" = 0)
    or ("academy_node"."reward_ledger"."kind" = 'REDEEM' and "academy_node"."reward_ledger"."points_delta" < 0 and "academy_node"."reward_ledger"."nodes_delta" > 0)
    or ("academy_node"."reward_ledger"."kind" in ('JOIN', 'STUDIO', 'KURSUS') and "academy_node"."reward_ledger"."points_delta" = 0 and "academy_node"."reward_ledger"."nodes_delta" < 0)
    or ("academy_node"."reward_ledger"."kind" in ('SEWA', 'BELI', 'KEMBALI') and "academy_node"."reward_ledger"."points_delta" = 0 and "academy_node"."reward_ledger"."nodes_delta" > 0));--> statement-breakpoint
ALTER TABLE "academy"."payment_orders" ADD CONSTRAINT "payment_orders_voucher_count_ck" CHECK (("academy"."payment_orders"."kind" = 'VOUCHER') = ("academy"."payment_orders"."voucher_count" is not null and "academy"."payment_orders"."voucher_count" > 0));--> statement-breakpoint
ALTER TABLE "academy"."payment_orders" ADD CONSTRAINT "payment_orders_vouchers_used_ck" CHECK ("academy"."payment_orders"."vouchers_used" >= 0 and "academy"."payment_orders"."voucher_amount" >= 0 and ("academy"."payment_orders"."kind" = 'COURSE' or "academy"."payment_orders"."vouchers_used" = 0));