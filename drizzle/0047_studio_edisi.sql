CREATE TABLE "academy"."course_revisions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"course_id" uuid NOT NULL,
	"project_id" uuid,
	"user_id" uuid NOT NULL,
	"edition" integer NOT NULL,
	"title" varchar(150) NOT NULL,
	"description" text,
	"modules" jsonb NOT NULL,
	"questions" jsonb NOT NULL,
	"exam_enabled" boolean DEFAULT false NOT NULL,
	"cover_asset_id" uuid,
	"pdf_bytes" integer,
	"status" varchar(16) DEFAULT 'PENDING_REVIEW' NOT NULL,
	"submitted_at" timestamp DEFAULT now() NOT NULL,
	"reviewed_by" uuid,
	"reviewed_at" timestamp,
	"review_note" text,
	CONSTRAINT "course_revisions_status_ck" CHECK ("academy"."course_revisions"."status" in ('PENDING_REVIEW', 'APPROVED', 'REJECTED'))
);
--> statement-breakpoint
ALTER TABLE "academy"."courses" ADD COLUMN "edition" integer DEFAULT 1 NOT NULL;--> statement-breakpoint
ALTER TABLE "academy"."studio_projects" ADD COLUMN "edition" integer DEFAULT 1 NOT NULL;--> statement-breakpoint
ALTER TABLE "academy"."studio_projects" ADD COLUMN "edition_open" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "academy"."studio_projects" ADD COLUMN "archived_at" timestamp;--> statement-breakpoint
ALTER TABLE "academy"."course_revisions" ADD CONSTRAINT "course_revisions_course_id_courses_id_fk" FOREIGN KEY ("course_id") REFERENCES "academy"."courses"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "academy"."course_revisions" ADD CONSTRAINT "course_revisions_project_id_studio_projects_id_fk" FOREIGN KEY ("project_id") REFERENCES "academy"."studio_projects"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "academy"."course_revisions" ADD CONSTRAINT "course_revisions_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "academy"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "academy"."course_revisions" ADD CONSTRAINT "course_revisions_reviewed_by_users_id_fk" FOREIGN KEY ("reviewed_by") REFERENCES "academy"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "course_revisions_course_idx" ON "academy"."course_revisions" USING btree ("course_id","submitted_at");--> statement-breakpoint
CREATE INDEX "course_revisions_status_idx" ON "academy"."course_revisions" USING btree ("status","submitted_at");--> statement-breakpoint
CREATE UNIQUE INDEX "course_revisions_one_pending" ON "academy"."course_revisions" USING btree ("course_id") WHERE "academy"."course_revisions"."status" = 'PENDING_REVIEW';