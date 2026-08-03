ALTER TABLE "migration_job" ADD COLUMN "kind" text DEFAULT 'plesk' NOT NULL;--> statement-breakpoint
ALTER TABLE "wp_site" ADD COLUMN "hostingMode" text DEFAULT 'coolify' NOT NULL;--> statement-breakpoint
ALTER TABLE "wp_site" ADD COLUMN "legacyCoolifyServiceId" text;