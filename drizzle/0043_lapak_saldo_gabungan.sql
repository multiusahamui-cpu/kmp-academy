ALTER TABLE "academy"."studio_rentals" ADD COLUMN "ai_budget_rp" bigint DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "academy"."studio_rentals" ADD COLUMN "video_seconds" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "academy"."studio_rentals" ADD COLUMN "quota_mb" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
-- Sewa lama: saldo sesuai Konfigurasi bawaan saat fitur dipasang (Rp35.000, 30 detik, 50 MB per Lapak).
UPDATE "academy"."studio_rentals" SET "ai_budget_rp" = "months" * 35000, "video_seconds" = "months" * 30, "quota_mb" = "months" * 50 WHERE "ai_budget_rp" = 0 AND "quota_mb" = 0;
