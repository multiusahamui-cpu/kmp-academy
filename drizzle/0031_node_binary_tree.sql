CREATE TABLE "academy_node"."binary_tree" (
	"user_id" uuid PRIMARY KEY NOT NULL,
	"parent_user_id" uuid,
	"side" varchar(5),
	"depth" integer DEFAULT 0 NOT NULL,
	"sponsor_user_id" uuid,
	"placed_by" uuid,
	"placed_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "node_tree_side_ck" CHECK ("academy_node"."binary_tree"."side" in ('LEFT', 'RIGHT')),
	CONSTRAINT "node_tree_shape_ck" CHECK (("academy_node"."binary_tree"."parent_user_id" is null and "academy_node"."binary_tree"."side" is null and "academy_node"."binary_tree"."depth" = 0) or ("academy_node"."binary_tree"."parent_user_id" is not null and "academy_node"."binary_tree"."side" is not null and "academy_node"."binary_tree"."depth" > 0))
);
--> statement-breakpoint
ALTER TABLE "academy_node"."binary_tree" ADD CONSTRAINT "binary_tree_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "academy"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "academy_node"."binary_tree" ADD CONSTRAINT "binary_tree_parent_user_id_binary_tree_user_id_fk" FOREIGN KEY ("parent_user_id") REFERENCES "academy_node"."binary_tree"("user_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "academy_node"."binary_tree" ADD CONSTRAINT "binary_tree_sponsor_user_id_users_id_fk" FOREIGN KEY ("sponsor_user_id") REFERENCES "academy"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "academy_node"."binary_tree" ADD CONSTRAINT "binary_tree_placed_by_users_id_fk" FOREIGN KEY ("placed_by") REFERENCES "academy"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "node_tree_single_root_uq" ON "academy_node"."binary_tree" USING btree ((true)) WHERE "academy_node"."binary_tree"."parent_user_id" is null;--> statement-breakpoint
CREATE UNIQUE INDEX "node_tree_parent_side_uq" ON "academy_node"."binary_tree" USING btree ("parent_user_id","side");--> statement-breakpoint
CREATE INDEX "node_tree_sponsor_idx" ON "academy_node"."binary_tree" USING btree ("sponsor_user_id");--> statement-breakpoint
-- Root wajib SUPERADMIN; posisi di matriks tidak dapat diubah atau dihapus.
-- Penghapusan hanya lewat prosedur reset resmi: SET LOCAL academy_node.allow_tree_reset = 'on'.
CREATE OR REPLACE FUNCTION "academy_node"."binary_tree_guard"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW.parent_user_id IS NULL AND NOT EXISTS (
      SELECT 1 FROM "academy"."users" u WHERE u.id = NEW.user_id AND u.role = 'SUPERADMIN'
    ) THEN
      RAISE EXCEPTION 'Root matriks binary harus akun SUPERADMIN' USING ERRCODE = 'check_violation';
    END IF;
    RETURN NEW;
  ELSIF TG_OP = 'UPDATE' THEN
    IF NEW.user_id IS DISTINCT FROM OLD.user_id OR NEW.parent_user_id IS DISTINCT FROM OLD.parent_user_id
       OR NEW.side IS DISTINCT FROM OLD.side OR NEW.depth IS DISTINCT FROM OLD.depth
       OR NEW.sponsor_user_id IS DISTINCT FROM OLD.sponsor_user_id OR NEW.placed_at IS DISTINCT FROM OLD.placed_at THEN
      RAISE EXCEPTION 'Posisi matriks binary bersifat permanen' USING ERRCODE = 'integrity_constraint_violation';
    END IF;
    RETURN NEW;
  ELSE
    IF coalesce(current_setting('academy_node.allow_tree_reset', true), '') <> 'on' THEN
      RAISE EXCEPTION 'Posisi matriks binary tidak dapat dihapus tanpa prosedur reset' USING ERRCODE = 'integrity_constraint_violation';
    END IF;
    RETURN OLD;
  END IF;
END $$;
--> statement-breakpoint
CREATE TRIGGER "binary_tree_guard_trg" BEFORE INSERT OR UPDATE OR DELETE ON "academy_node"."binary_tree"
  FOR EACH ROW EXECUTE FUNCTION "academy_node"."binary_tree_guard"();
--> statement-breakpoint
CREATE TRIGGER "binary_tree_no_truncate_trg" BEFORE TRUNCATE ON "academy_node"."binary_tree"
  FOR EACH STATEMENT EXECUTE FUNCTION "academy_node"."binary_tree_guard"();
