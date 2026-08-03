CREATE TABLE "account" (
	"id" text PRIMARY KEY NOT NULL,
	"accountId" text NOT NULL,
	"providerId" text NOT NULL,
	"userId" text NOT NULL,
	"accessToken" text,
	"refreshToken" text,
	"idToken" text,
	"accessTokenExpiresAt" timestamp,
	"refreshTokenExpiresAt" timestamp,
	"scope" text,
	"password" text,
	"createdAt" timestamp NOT NULL,
	"updatedAt" timestamp NOT NULL
);
--> statement-breakpoint
CREATE TABLE "app_settings" (
	"key" text PRIMARY KEY NOT NULL,
	"value" text NOT NULL,
	"updatedAt" timestamp NOT NULL
);
--> statement-breakpoint
CREATE TABLE "backup" (
	"id" text PRIMARY KEY NOT NULL,
	"siteId" text NOT NULL,
	"type" text NOT NULL,
	"status" text DEFAULT 'pending' NOT NULL,
	"filePath" text,
	"sizeBytes" integer,
	"errorMessage" text,
	"gdriveFileId" text,
	"gdriveWebViewLink" text,
	"gdriveDownloadLink" text,
	"isAutoBackup" boolean DEFAULT false NOT NULL,
	"createdAt" timestamp NOT NULL,
	"completedAt" timestamp,
	"restoreStatus" text,
	"restoreLog" text,
	"restoreCompletedAt" timestamp
);
--> statement-breakpoint
CREATE TABLE "migration_job" (
	"id" text PRIMARY KEY NOT NULL,
	"siteId" text,
	"sourceDomain" text NOT NULL,
	"sourceHost" text NOT NULL,
	"sourceUser" text DEFAULT 'root' NOT NULL,
	"status" text DEFAULT 'pending' NOT NULL,
	"progress" integer DEFAULT 0 NOT NULL,
	"logs" text,
	"errorMessage" text,
	"createdAt" timestamp NOT NULL,
	"completedAt" timestamp
);
--> statement-breakpoint
CREATE TABLE "session" (
	"id" text PRIMARY KEY NOT NULL,
	"expiresAt" timestamp NOT NULL,
	"token" text NOT NULL,
	"createdAt" timestamp NOT NULL,
	"updatedAt" timestamp NOT NULL,
	"ipAddress" text,
	"userAgent" text,
	"userId" text NOT NULL,
	CONSTRAINT "session_token_unique" UNIQUE("token")
);
--> statement-breakpoint
CREATE TABLE "site_monitor" (
	"id" text PRIMARY KEY NOT NULL,
	"siteId" text NOT NULL,
	"status" text NOT NULL,
	"responseTimeMs" integer,
	"statusCode" integer,
	"checkedAt" timestamp NOT NULL
);
--> statement-breakpoint
CREATE TABLE "user" (
	"id" text PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"email" text NOT NULL,
	"emailVerified" boolean NOT NULL,
	"image" text,
	"createdAt" timestamp NOT NULL,
	"updatedAt" timestamp NOT NULL,
	CONSTRAINT "user_email_unique" UNIQUE("email")
);
--> statement-breakpoint
CREATE TABLE "verification" (
	"id" text PRIMARY KEY NOT NULL,
	"identifier" text NOT NULL,
	"value" text NOT NULL,
	"expiresAt" timestamp NOT NULL,
	"createdAt" timestamp,
	"updatedAt" timestamp
);
--> statement-breakpoint
CREATE TABLE "wp_site" (
	"id" text PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"domain" text NOT NULL,
	"coolifyServiceId" text,
	"coolifyProjectId" text,
	"status" text DEFAULT 'active' NOT NULL,
	"phpVersion" text DEFAULT '8.3',
	"dbName" text,
	"dbUser" text,
	"dbPassword" text,
	"coolifyDbServiceId" text,
	"notes" text,
	"createdAt" timestamp NOT NULL,
	"updatedAt" timestamp NOT NULL,
	CONSTRAINT "wp_site_domain_unique" UNIQUE("domain")
);
--> statement-breakpoint
ALTER TABLE "account" ADD CONSTRAINT "account_userId_user_id_fk" FOREIGN KEY ("userId") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "backup" ADD CONSTRAINT "backup_siteId_wp_site_id_fk" FOREIGN KEY ("siteId") REFERENCES "public"."wp_site"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "migration_job" ADD CONSTRAINT "migration_job_siteId_wp_site_id_fk" FOREIGN KEY ("siteId") REFERENCES "public"."wp_site"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "session" ADD CONSTRAINT "session_userId_user_id_fk" FOREIGN KEY ("userId") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "site_monitor" ADD CONSTRAINT "site_monitor_siteId_wp_site_id_fk" FOREIGN KEY ("siteId") REFERENCES "public"."wp_site"("id") ON DELETE cascade ON UPDATE no action;