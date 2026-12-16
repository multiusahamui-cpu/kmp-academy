CREATE TABLE "academy"."hr_partners" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"status" varchar(12) DEFAULT 'DRAFT' NOT NULL,
	"company_name" varchar(150) DEFAULT '' NOT NULL,
	"nib" varchar(13) DEFAULT '' NOT NULL,
	"website" varchar(200) DEFAULT '' NOT NULL,
	"pic_name" varchar(100) DEFAULT '' NOT NULL,
	"pic_title" varchar(100) DEFAULT '' NOT NULL,
	"phone" varchar(20),
	"work_email" varchar(200) DEFAULT '' NOT NULL,
	"work_email_verified_at" timestamp,
	"otp_hash" varchar(64),
	"otp_expires_at" timestamp,
	"otp_attempts" integer DEFAULT 0 NOT NULL,
	"otp_sent_at" timestamp,
	"doc_key" text,
	"doc_mime" varchar(50),
	"submitted_at" timestamp,
	"review_note" text,
	"reviewed_by" uuid,
	"reviewed_at" timestamp,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "hr_partners_status_ck" CHECK ("academy"."hr_partners"."status" in ('DRAFT', 'PENDING', 'VERIFIED', 'REJECTED', 'SUSPENDED'))
);
--> statement-breakpoint
ALTER TABLE "academy"."talent_inquiries" ADD COLUMN "partner_id" uuid;--> statement-breakpoint
ALTER TABLE "academy"."hr_partners" ADD CONSTRAINT "hr_partners_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "academy"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "academy"."hr_partners" ADD CONSTRAINT "hr_partners_reviewed_by_users_id_fk" FOREIGN KEY ("reviewed_by") REFERENCES "academy"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "hr_partners_user_uq" ON "academy"."hr_partners" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "hr_partners_status_idx" ON "academy"."hr_partners" USING btree ("status","submitted_at");--> statement-breakpoint
ALTER TABLE "academy"."talent_inquiries" ADD CONSTRAINT "talent_inquiries_partner_id_hr_partners_id_fk" FOREIGN KEY ("partner_id") REFERENCES "academy"."hr_partners"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "talent_inquiries_partner_idx" ON "academy"."talent_inquiries" USING btree ("partner_id","created_at");