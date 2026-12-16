ALTER TABLE "academy"."courses" ADD COLUMN "language" varchar(5) DEFAULT 'id' NOT NULL;--> statement-breakpoint
ALTER TABLE "academy"."studio_projects" ADD COLUMN "language" varchar(5) DEFAULT 'id' NOT NULL;--> statement-breakpoint
ALTER TABLE "academy"."studio_projects" ADD COLUMN "source_project_id" uuid;--> statement-breakpoint
ALTER TABLE "academy"."studio_projects" ADD COLUMN "translation" jsonb;--> statement-breakpoint
ALTER TABLE "academy"."studio_projects" ADD CONSTRAINT "studio_projects_source_project_id_studio_projects_id_fk" FOREIGN KEY ("source_project_id") REFERENCES "academy"."studio_projects"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "studio_projects_source_lang_unique" ON "academy"."studio_projects" USING btree ("source_project_id","language") WHERE "academy"."studio_projects"."source_project_id" is not null;--> statement-breakpoint
ALTER TABLE "academy"."studio_projects" ADD CONSTRAINT "studio_projects_language_ck" CHECK ("academy"."studio_projects"."language" in ('id', 'en', 'ms', 'es', 'ar', 'zh', 'ja', 'ko'));