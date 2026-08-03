CREATE TABLE IF NOT EXISTS "activity_log" (
	"id" text PRIMARY KEY NOT NULL,
	"userId" text,
	"userEmail" text,
	"action" text NOT NULL,
	"targetType" text,
	"targetId" text,
	"targetLabel" text,
	"status" text DEFAULT 'success' NOT NULL,
	"details" text,
	"ipAddress" text,
	"createdAt" timestamp NOT NULL
);
--> statement-breakpoint
ALTER TABLE "backup" ADD COLUMN IF NOT EXISTS "importedFromDrive" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "backup" ADD COLUMN IF NOT EXISTS "logs" text;--> statement-breakpoint
ALTER TABLE "user" ADD COLUMN IF NOT EXISTS "role" text DEFAULT 'operator' NOT NULL;--> statement-breakpoint
ALTER TABLE "wp_site" ADD COLUMN IF NOT EXISTS "domainRegistrar" text;--> statement-breakpoint
ALTER TABLE "wp_site" ADD COLUMN IF NOT EXISTS "domainExpiryDate" timestamp;--> statement-breakpoint
ALTER TABLE "wp_site" ADD COLUMN IF NOT EXISTS "domainNameServers" text;--> statement-breakpoint
ALTER TABLE "wp_site" ADD COLUMN IF NOT EXISTS "domainLastCheckedAt" timestamp;--> statement-breakpoint
ALTER TABLE "wp_site" ADD COLUMN IF NOT EXISTS "domainCheckError" text;--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "activity_log_createdAt_idx" ON "activity_log" USING btree ("createdAt" DESC NULLS LAST);
--> statement-breakpoint
-- Faz 20-22 arasında bu değişiklikler resmi migration olmadan instrumentation.ts
-- içinde ad-hoc "IF NOT EXISTS" DDL ile canlıya uygulanmıştı (bkz. Faz 34 notu,
-- src/instrumentation.ts). Bu dosya CANLI (zaten bu kolonlara/tabloya sahip) ve
-- YENİ/boş veritabanlarında GÜVENLE aynı şekilde çalışacak şekilde "IF NOT
-- EXISTS" ile korunuyor. FK constraint için de aynı güvenlik amacıyla
-- "duplicate_object" istisnası yakalanıyor (canlıda tablo ad-hoc oluşturulurken
-- farklı adla bir FK zaten eklenmiş olabilir).
DO $$ BEGIN
 ALTER TABLE "activity_log" ADD CONSTRAINT "activity_log_userId_user_id_fk" FOREIGN KEY ("userId") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
-- İlk kullanıcıyı otomatik "admin" yap (boş DB'de tek kullanıcı varsa) — bu veri
-- taşıması da önceden instrumentation.ts'de ad-hoc çalıştırılıyordu, artık
-- "role" kolonunu ekleyen bu migration'ın parçası olarak tek bir yerde.
UPDATE "user" SET "role" = 'admin'
WHERE "id" = (SELECT "id" FROM "user" ORDER BY "createdAt" ASC LIMIT 1)
  AND NOT EXISTS (SELECT 1 FROM "user" WHERE "role" = 'admin');
