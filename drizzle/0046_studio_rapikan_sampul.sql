CREATE TABLE "academy"."studio_snapshots" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"project_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"label" varchar(120) NOT NULL,
	"title" varchar(150) NOT NULL,
	"data" jsonb NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "academy"."users" ADD COLUMN "author_bio" text;--> statement-breakpoint
ALTER TABLE "academy"."studio_snapshots" ADD CONSTRAINT "studio_snapshots_project_id_studio_projects_id_fk" FOREIGN KEY ("project_id") REFERENCES "academy"."studio_projects"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "academy"."studio_snapshots" ADD CONSTRAINT "studio_snapshots_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "academy"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "studio_snapshots_project_idx" ON "academy"."studio_snapshots" USING btree ("project_id","created_at");