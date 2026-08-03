CREATE TABLE IF NOT EXISTS "security_scan" (
	"id" text PRIMARY KEY NOT NULL,
	"siteId" text NOT NULL,
	"status" text DEFAULT 'running' NOT NULL,
	"triggeredBy" text DEFAULT 'manual' NOT NULL,
	"filesScanned" integer,
	"threatsFound" integer DEFAULT 0 NOT NULL,
	"threatsQuarantined" integer DEFAULT 0 NOT NULL,
	"dbThreatsFound" integer DEFAULT 0 NOT NULL,
	"dbThreatsCleaned" integer DEFAULT 0 NOT NULL,
	"findings" text,
	"logs" text,
	"errorMessage" text,
	"createdAt" timestamp NOT NULL,
	"completedAt" timestamp
);
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "security_scan" ADD CONSTRAINT "security_scan_siteId_wp_site_id_fk" FOREIGN KEY ("siteId") REFERENCES "public"."wp_site"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
