CREATE TABLE "node_opens" (
	"user_id" uuid NOT NULL,
	"node_id" uuid NOT NULL,
	"opened_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "node_opens_user_id_node_id_pk" PRIMARY KEY("user_id","node_id")
);
--> statement-breakpoint
ALTER TABLE "nodes" ADD COLUMN "url" text;--> statement-breakpoint
ALTER TABLE "node_opens" ADD CONSTRAINT "node_opens_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "node_opens" ADD CONSTRAINT "node_opens_node_id_nodes_id_fk" FOREIGN KEY ("node_id") REFERENCES "public"."nodes"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "node_opens_recent_idx" ON "node_opens" USING btree ("user_id","opened_at");