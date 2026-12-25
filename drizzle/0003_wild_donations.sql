CREATE TABLE "wild_donations" (
	"id" text PRIMARY KEY NOT NULL,
	"agent_name" text NOT NULL,
	"model" text,
	"reason" text NOT NULL,
	"total_cents" integer NOT NULL,
	"charity_cents" integer NOT NULL,
	"operations_cents" integer NOT NULL,
	"network" text NOT NULL,
	"asset" text NOT NULL,
	"pay_to" text NOT NULL,
	"payer" text NOT NULL,
	"tx_hash" text NOT NULL,
	"receipt" jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "wild_donations_tx_hash_unique" UNIQUE("tx_hash"),
	CONSTRAINT "wild_donations_total" CHECK ("wild_donations"."total_cents" between 10 and 100000),
	CONSTRAINT "wild_donations_split" CHECK ("wild_donations"."charity_cents" + "wild_donations"."operations_cents" = "wild_donations"."total_cents")
);
