CREATE TABLE "academy"."studio_ai_chats" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"project_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"role" varchar(4) NOT NULL,
	"mode" varchar(5) NOT NULL,
	"item_index" integer,
	"content" text NOT NULL,
	"cost_rp" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "academy"."studio_ai_chats" ADD CONSTRAINT "studio_ai_chats_project_id_studio_projects_id_fk" FOREIGN KEY ("project_id") REFERENCES "academy"."studio_projects"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "academy"."studio_ai_chats" ADD CONSTRAINT "studio_ai_chats_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "academy"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "studio_ai_chats_project_idx" ON "academy"."studio_ai_chats" USING btree ("project_id","created_at");