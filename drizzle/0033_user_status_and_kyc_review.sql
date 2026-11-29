CREATE TABLE "academy"."user_status_events" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"from_status" varchar(12) NOT NULL,
	"to_status" varchar(12) NOT NULL,
	"reason" text NOT NULL,
	"actor_id" uuid,
	"created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "academy"."kyc_records" ADD COLUMN "review_note" text;--> statement-breakpoint
ALTER TABLE "academy"."user_status_events" ADD CONSTRAINT "user_status_events_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "academy"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "academy"."user_status_events" ADD CONSTRAINT "user_status_events_actor_id_users_id_fk" FOREIGN KEY ("actor_id") REFERENCES "academy"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "user_status_events_user_idx" ON "academy"."user_status_events" USING btree ("user_id","created_at");