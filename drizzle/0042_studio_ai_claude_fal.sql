CREATE TABLE "academy"."studio_media_jobs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"project_id" uuid NOT NULL,
	"session_index" integer,
	"prompt" text NOT NULL,
	"seconds" integer NOT NULL,
	"model" varchar(80) NOT NULL,
	"fal_request_id" varchar(100) NOT NULL,
	"status_url" text NOT NULL,
	"response_url" text NOT NULL,
	"status" varchar(10) DEFAULT 'PENDING' NOT NULL,
	"asset_id" uuid,
	"cost_rp" integer DEFAULT 0 NOT NULL,
	"error" varchar(300),
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "studio_media_jobs_status_ck" CHECK ("academy"."studio_media_jobs"."status" in ('PENDING', 'DONE', 'FAILED')),
	CONSTRAINT "studio_media_jobs_seconds_ck" CHECK ("academy"."studio_media_jobs"."seconds" between 4 and 12)
);
--> statement-breakpoint
ALTER TABLE "academy"."studio_ai_usage" ADD COLUMN "model" varchar(80);--> statement-breakpoint
ALTER TABLE "academy"."studio_ai_usage" ADD COLUMN "cost_rp" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "academy"."studio_ai_usage" ADD COLUMN "units" integer;--> statement-breakpoint
ALTER TABLE "academy"."studio_assets" ADD COLUMN "source" varchar(12) DEFAULT 'UPLOAD' NOT NULL;--> statement-breakpoint
ALTER TABLE "academy"."studio_media_jobs" ADD CONSTRAINT "studio_media_jobs_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "academy"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "academy"."studio_media_jobs" ADD CONSTRAINT "studio_media_jobs_project_id_studio_projects_id_fk" FOREIGN KEY ("project_id") REFERENCES "academy"."studio_projects"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "academy"."studio_media_jobs" ADD CONSTRAINT "studio_media_jobs_asset_id_studio_assets_id_fk" FOREIGN KEY ("asset_id") REFERENCES "academy"."studio_assets"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "studio_media_jobs_user_idx" ON "academy"."studio_media_jobs" USING btree ("user_id","created_at");--> statement-breakpoint
CREATE INDEX "studio_media_jobs_status_idx" ON "academy"."studio_media_jobs" USING btree ("status","created_at");