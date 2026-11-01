/**
 * DB-backed config — DB değeri önce, env var fallback.
 * Her server-side call'da fresh okur (cache yok).
 */
import { db } from "@/lib/db";
import { appSettings } from "@/lib/db/schema";

export type AppConfig = {
  coolifyApiUrl: string;
  coolifyApiToken: string;
  sshHost: string;
  sshPort: string;
  sshUser: string;
  sshPassword: string;
  sshPrivateKey: string;
  mysqlContainer: string;
  mysqlRootPassword: string;
  mysqlUser: string;
  mysqlPassword: string;
  redisHost: string;
  redisPort: string;
  redisUsername: string;
  redisPassword: string;
  // Yedekleme zamanlaması (Faz 23 — Yedekleme Ayarları modülü)
  backupEnabled: string;       // "true" | "false" — otomatik (zamanlanmış) yedekleme açık/kapalı, varsayılan açık
  backupCron: string;          // cron ifadesi, örn. "0 2 * * *" (her gece 02:00) — boşsa varsayılan kullanılır
  backupRetentionDays: string; // kaç günden eski TAMAMLANMIŞ yedekler otomatik silinir (0/boş = sınırsız)
  backupMaxCount: string;      // site başına en fazla kaç yedek tutulur (0/boş = sınırsız)
  // Domain takibi (DomScan API)
  domscanApiKey: string;
  // Güvenlik taraması (ClamAV + DB zararlı-kod taraması — Faz 35)
  securityScanEnabled: string;      // "true" | "false" — otomatik (zamanlanmış) tarama açık/kapalı, varsayılan açık
  securityScanCron: string;         // cron ifadesi, örn. "30 3 * * *"
  securityScanAutoCleanDb: string;  // "true" | "false" — DB'de bulunan zararlı içeriği otomatik temizle
};

export const CONFIG_KEYS: (keyof AppConfig)[] = [
  "coolifyApiUrl", "coolifyApiToken",
  "sshHost", "sshPort", "sshUser", "sshPassword", "sshPrivateKey",
  "mysqlContainer", "mysqlRootPassword", "mysqlUser", "mysqlPassword",
  "redisHost", "redisPort", "redisUsername", "redisPassword",
  "backupEnabled", "backupCron", "backupRetentionDays", "backupMaxCount",
  "domscanApiKey",
  "securityScanEnabled", "securityScanCron", "securityScanAutoCleanDb",
];

// DB key → env var eşleştirmesi
const ENV_MAP: Record<keyof AppConfig, string> = {
  coolifyApiUrl:        "COOLIFY_API_URL",
  coolifyApiToken:      "COOLIFY_API_TOKEN",
  sshHost:              "COOLIFY_SERVER_SSH_HOST",
  sshPort:              "COOLIFY_SERVER_SSH_PORT",
  sshUser:              "COOLIFY_SERVER_SSH_USER",
  sshPassword:          "COOLIFY_SERVER_SSH_PASSWORD",
  sshPrivateKey:        "COOLIFY_SSH_PRIVATE_KEY",
  mysqlContainer:       "SHARED_MYSQL_CONTAINER",
  mysqlRootPassword:    "SHARED_MYSQL_ROOT_PASSWORD",
  mysqlUser:            "SHARED_MYSQL_USER",
  mysqlPassword:        "SHARED_MYSQL_PASSWORD",
  redisHost:            "SHARED_REDIS_HOST",
  redisPort:            "SHARED_REDIS_PORT",
  redisUsername:        "SHARED_REDIS_USERNAME",
  redisPassword:        "SHARED_REDIS_PASSWORD",
  backupEnabled:        "BACKUP_ENABLED",
  backupCron:           "BACKUP_CRON",
  backupRetentionDays:  "BACKUP_RETENTION_DAYS",
  backupMaxCount:       "BACKUP_MAX_COUNT",
  domscanApiKey:        "DOMSCAN_API_KEY",
  securityScanEnabled:      "SECURITY_SCAN_ENABLED",
  securityScanCron:         "SECURITY_SCAN_CRON",
  securityScanAutoCleanDb:  "SECURITY_SCAN_AUTO_CLEAN_DB",
};

export async function getConfig(): Promise<AppConfig> {
  const rows = await db.select().from(appSettings);
  const dbMap = new Map(rows.map((r) => [r.key, r.value]));

  // `||` (``??`` değil): Ayarlar formu tüm alanları kaydettiği için DB'de BOŞ
  // string ("") olarak duran bir alan env değerini ezip yapılandırmayı
  // siliyordu — boş DB değeri "ayarlanmamış" sayılır, env'e düşülür.
  const get = (key: keyof AppConfig): string =>
    dbMap.get(`config_${key}`) || process.env[ENV_MAP[key]] || "";

  return Object.fromEntries(
    CONFIG_KEYS.map((k) => [k, get(k)])
  ) as AppConfig;
}

export async function saveConfig(updates: Partial<AppConfig>): Promise<void> {
  const now = new Date();
  for (const [key, value] of Object.entries(updates)) {
    if (value === undefined || value === null) continue;
    await db
      .insert(appSettings)
      .values({ key: `config_${key}`, value: String(value), updatedAt: now })
      .onConflictDoUpdate({
        target: appSettings.key,
        set: { value: String(value), updatedAt: now },
      });
  }
}
