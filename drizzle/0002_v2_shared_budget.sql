CREATE TABLE "task_purchases" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"run_id" uuid NOT NULL,
	"attempt" integer NOT NULL,
	"field_index" integer NOT NULL,
	"price_cents" integer NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "task_purchases_run_attempt_field" UNIQUE("run_id","attempt","field_index"),
	CONSTRAINT "task_purchases_field" CHECK ("task_purchases"."field_index" between 1 and 5),
	CONSTRAINT "task_purchases_price" CHECK ("task_purchases"."price_cents" in (5, 10, 15, 25, 45))
);
--> statement-breakpoint
CREATE TABLE "task_submissions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"run_id" uuid NOT NULL,
	"attempt" integer NOT NULL,
	"answers" jsonb NOT NULL,
	"matched" integer NOT NULL,
	"score" integer NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "task_submissions_run_attempt" UNIQUE("run_id","attempt"),
	CONSTRAINT "task_submissions_matched" CHECK ("task_submissions"."matched" between 0 and 5),
	CONSTRAINT "task_submissions_score" CHECK ("task_submissions"."score" between 0 and 100)
);
--> statement-breakpoint
ALTER TABLE "page_views" ADD COLUMN "attempt" integer DEFAULT 1 NOT NULL;--> statement-breakpoint
ALTER TABLE "runs" ADD COLUMN "task_targets" jsonb;--> statement-breakpoint
ALTER TABLE "task_purchases" ADD CONSTRAINT "task_purchases_run_id_runs_id_fk" FOREIGN KEY ("run_id") REFERENCES "public"."runs"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "task_submissions" ADD CONSTRAINT "task_submissions_run_id_runs_id_fk" FOREIGN KEY ("run_id") REFERENCES "public"."runs"("id") ON DELETE no action ON UPDATE no action;