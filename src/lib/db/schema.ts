import { pgTable, text, integer, boolean, timestamp, index } from "drizzle-orm/pg-core";

export const user = pgTable("user", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  email: text("email").notNull().unique(),
  emailVerified: boolean("emailVerified").notNull(),
  image: text("image"),
  // RBAC: "admin" tüm yazma haklarına sahip, "operator" siteler ve içerik
  // yönetimi yapabilir ama kullanıcı/ayar/sistem değiştiremez, "viewer" sadece
  // okuma yapar (get endpoint'leri). Varsayılan yeni kullanıcı "operator".
  role: text("role").$type<"admin" | "operator" | "viewer">().notNull().default("operator"),
  createdAt: timestamp("createdAt").notNull(),
  updatedAt: timestamp("updatedAt").notNull(),
});

export const session = pgTable("session", {
  id: text("id").primaryKey(),
  expiresAt: timestamp("expiresAt").notNull(),
  token: text("token").notNull().unique(),
  createdAt: timestamp("createdAt").notNull(),
  updatedAt: timestamp("updatedAt").notNull(),
  ipAddress: text("ipAddress"),
  userAgent: text("userAgent"),
  userId: text("userId")
    .notNull()
    .references(() => user.id, { onDelete: "cascade" }),
});

export const account = pgTable("account", {
  id: text("id").primaryKey(),
  accountId: text("accountId").notNull(),
  providerId: text("providerId").notNull(),
  userId: text("userId")
    .notNull()
    .references(() => user.id, { onDelete: "cascade" }),
  accessToken: text("accessToken"),
  refreshToken: text("refreshToken"),
  idToken: text("idToken"),
  accessTokenExpiresAt: timestamp("accessTokenExpiresAt"),
  refreshTokenExpiresAt: timestamp("refreshTokenExpiresAt"),
  scope: text("scope"),
  password: text("password"),
  createdAt: timestamp("createdAt").notNull(),
  updatedAt: timestamp("updatedAt").notNull(),
});

export const verification = pgTable("verification", {
  id: text("id").primaryKey(),
  identifier: text("identifier").notNull(),
  value: text("value").notNull(),
  expiresAt: timestamp("expiresAt").notNull(),
  createdAt: timestamp("createdAt"),
  updatedAt: timestamp("updatedAt"),
});

// CoolWP özel tabloları
export const wpSite = pgTable("wp_site", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  domain: text("domain").notNull().unique(),
  coolifyServiceId: text("coolifyServiceId"),
  coolifyProjectId: text("coolifyProjectId"),
  status: text("status").$type<"active" | "stopped" | "migrating" | "error">()
    .notNull()
    .default("active"),
  phpVersion: text("phpVersion").default("8.3"),
  dbName: text("dbName"),
  dbUser: text("dbUser"),
  dbPassword: text("dbPassword"),
  coolifyDbServiceId: text("coolifyDbServiceId"),
  notes: text("notes"),
  // Paylaşımlı Hosting Container — "coolify" (her site ayrı container) | "shared" (tek OpenLiteSpeed container)
  hostingMode: text("hostingMode").$type<"coolify" | "shared">().notNull().default("coolify"),
  legacyCoolifyServiceId: text("legacyCoolifyServiceId"),
  // Domain takibi (DomScan API — WHOIS: kalan süre + nameserver)
  domainRegistrar: text("domainRegistrar"),
  domainExpiryDate: timestamp("domainExpiryDate"),
  domainNameServers: text("domainNameServers"),      // JSON string array
  domainLastCheckedAt: timestamp("domainLastCheckedAt"),
  domainCheckError: text("domainCheckError"),
  createdAt: timestamp("createdAt").notNull(),
  updatedAt: timestamp("updatedAt").notNull(),
});

export const backup = pgTable("backup", {
  id: text("id").primaryKey(),
  siteId: text("siteId")
    .notNull()
    .references(() => wpSite.id, { onDelete: "cascade" }),
  type: text("type").$type<"files" | "database" | "full">().notNull(),
  status: text("status").$type<"pending" | "running" | "completed" | "failed">()
    .notNull()
    .default("pending"),
  filePath: text("filePath"),
  sizeBytes: integer("sizeBytes"),
  errorMessage: text("errorMessage"),
  // Google Drive alanları
  gdriveFileId: text("gdriveFileId"),
  gdriveWebViewLink: text("gdriveWebViewLink"),
  gdriveDownloadLink: text("gdriveDownloadLink"),
  isAutoBackup: boolean("isAutoBackup").notNull().default(false),
  // Çapraz panel görünürlüğü: bu yedek, başka bir panel/makineden Google Drive
  // taraması ile otomatik içe aktarıldıysa true (bkz. src/lib/backup-sync.ts)
  importedFromDrive: boolean("importedFromDrive").notNull().default(false),
  // Canlı ilerleme logu — nerede tıkandığı görülebilsin diye (donma/hata teşhisi)
  logs: text("logs"),
  createdAt: timestamp("createdAt").notNull(),
  completedAt: timestamp("completedAt"),
  // Geri yükleme takibi
  restoreStatus: text("restoreStatus").$type<"running" | "completed" | "failed">(),
  restoreLog: text("restoreLog"),
  restoreCompletedAt: timestamp("restoreCompletedAt"),
});

export const migrationJob = pgTable("migration_job", {
  id: text("id").primaryKey(),
  siteId: text("siteId").references(() => wpSite.id, { onDelete: "set null" }),
  // "plesk" = Plesk SSH'tan Coolify'a taşıma | "shared_migrate" = Coolify ayrı container'dan Paylaşımlı Hosting Container'a konsolidasyon
  kind: text("kind").$type<"plesk" | "shared_migrate">().notNull().default("plesk"),
  sourceDomain: text("sourceDomain").notNull(),
  sourceHost: text("sourceHost").notNull(),
  sourceUser: text("sourceUser").notNull().default("root"),
  status: text("status").$type<"pending" | "queued" | "connecting" | "copying_files" | "copying_db" | "deploying" | "updating_urls" | "completed" | "failed">()
    .notNull()
    .default("pending"),
  progress: integer("progress").notNull().default(0),
  logs: text("logs"),
  errorMessage: text("errorMessage"),
  createdAt: timestamp("createdAt").notNull(),
  completedAt: timestamp("completedAt"),
});

// CoolWP uygulama ayarları (key-value)
export const appSettings = pgTable("app_settings", {
  key: text("key").primaryKey(),
  value: text("value").notNull(),
  updatedAt: timestamp("updatedAt").notNull(),
});

// Kullanıcı aktivite / denetim (audit) günlüğü.
// Her yazma işlemi (site oluşturma/silme, güncelleme, ayar değişikliği, restart,
// yedek, migration, kullanıcı yönetimi) bu tabloya bir satır olarak yazılır.
export const activityLog = pgTable("activity_log", {
  id: text("id").primaryKey(),
  userId: text("userId").references(() => user.id, { onDelete: "set null" }),
  userEmail: text("userEmail"),                 // kullanıcı silinse bile tarih bulunsun
  action: text("action").notNull(),             // örn: "site.create", "site.delete", "wp.update", "service.restart"
  targetType: text("targetType"),               // "site" | "backup" | "service" | "user" | "setting" | ...
  targetId: text("targetId"),                   // ilgili kaynağın id/uuid'si
  targetLabel: text("targetLabel"),             // görüntüleme için (domain, kullanıcı adı vs.)
  status: text("status").$type<"success" | "failed">().notNull().default("success"),
  details: text("details"),                     // opsiyonel serbest metin / kısa JSON
  ipAddress: text("ipAddress"),
  createdAt: timestamp("createdAt").notNull(),
}, (table) => [
  index("activity_log_createdAt_idx").on(table.createdAt.desc()),
]);

// Güvenlik taramaları (ClamAV dosya taraması + DB zararlı-kod taraması)
export const securityScan = pgTable("security_scan", {
  id: text("id").primaryKey(),
  siteId: text("siteId")
    .notNull()
    .references(() => wpSite.id, { onDelete: "cascade" }),
  status: text("status").$type<"running" | "completed" | "failed">().notNull().default("running"),
  triggeredBy: text("triggeredBy").$type<"manual" | "scheduled">().notNull().default("manual"),
  filesScanned: integer("filesScanned"),
  threatsFound: integer("threatsFound").notNull().default(0),
  threatsQuarantined: integer("threatsQuarantined").notNull().default(0),
  dbThreatsFound: integer("dbThreatsFound").notNull().default(0),
  dbThreatsCleaned: integer("dbThreatsCleaned").notNull().default(0),
  // JSON dizi: { source: "file"|"database", path?, table?, signature/label, action, matchCount? }
  findings: text("findings"),
  logs: text("logs"),
  errorMessage: text("errorMessage"),
  createdAt: timestamp("createdAt").notNull(),
  completedAt: timestamp("completedAt"),
});

// Site sağlık izleme geçmişi
export const siteMonitor = pgTable("site_monitor", {
  id: text("id").primaryKey(),
  siteId: text("siteId")
    .notNull()
    .references(() => wpSite.id, { onDelete: "cascade" }),
  status: text("status").$type<"up" | "down" | "slow">().notNull(),
  responseTimeMs: integer("responseTimeMs"),
  statusCode: integer("statusCode"),
  checkedAt: timestamp("checkedAt").notNull(),
});
