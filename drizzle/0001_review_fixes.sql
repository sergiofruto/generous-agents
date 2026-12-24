ALTER TABLE "ledger" ADD COLUMN "routing" jsonb;--> statement-breakpoint
ALTER TABLE "runs" ADD COLUMN "decided_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "runs" ADD COLUMN "finish_reason" text;--> statement-breakpoint
ALTER TABLE "stages" ADD COLUMN "commitment_url" text;