CREATE TABLE "academy"."course_reward_changes" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"course_id" uuid NOT NULL,
	"from_percent" integer,
	"to_percent" integer NOT NULL,
	"changed_by" uuid,
	"note" varchar(200),
	"created_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "course_reward_changes_pct_ck" CHECK ("academy"."course_reward_changes"."to_percent" between 0 and 100)
);
--> statement-breakpoint
ALTER TABLE "academy"."course_reward_changes" ADD CONSTRAINT "course_reward_changes_course_id_courses_id_fk" FOREIGN KEY ("course_id") REFERENCES "academy"."courses"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "academy"."course_reward_changes" ADD CONSTRAINT "course_reward_changes_changed_by_users_id_fk" FOREIGN KEY ("changed_by") REFERENCES "academy"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "course_reward_changes_course_idx" ON "academy"."course_reward_changes" USING btree ("course_id","created_at");