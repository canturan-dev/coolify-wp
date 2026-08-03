import cron from "node-cron";
import { runDailyBackups, enforceBackupRetention } from "@/lib/backup-engine";
import { checkAllSites, pruneOldMonitorData } from "@/lib/site-monitor";
import { pruneOldActivity } from "@/lib/activity";
import { refreshAllSitesDomainInfo } from "@/lib/domscan";
import { runAllSecurityScans } from "@/lib/clamav";
import { getConfig } from "@/lib/config";

let initialized = false;
let backupTask: ReturnType<typeof cron.schedule> | null = null;
let securityScanTask: ReturnType<typeof cron.schedule> | null = null;

const DEFAULT_BACKUP_CRON = "0 2 * * *"; // her gece 02:00
const DEFAULT_SECURITY_SCAN_CRON = "30 3 * * *"; // her gece 03:30

/**
 * Ayarlar > Yedekleme'de zamanlama/açık-kapalı değiştiğinde çağrılır — mevcut
 * zamanlanmış görevi durdurup yeni ayarlarla yeniden kurar. Süreç yeniden
 * başlatmaya (restart) gerek YOK, değişiklik anında uygulanır.
 */
export async function rescheduleBackupCron(): Promise<void> {
  if (backupTask) {
    backupTask.stop();
    backupTask = null;
  }

  const cfg = await getConfig();
  if (cfg.backupEnabled === "false") {
    console.log("[CoolWP Cron] Otomatik yedekleme devre dışı (Ayarlar > Yedekleme'den açılabilir).");
    return;
  }

  const expr = cfg.backupCron?.trim() || DEFAULT_BACKUP_CRON;
  if (!cron.validate(expr)) {
    console.error(`[CoolWP Cron] Geçersiz yedekleme cron ifadesi: "${expr}" — otomatik yedekleme devre dışı kaldı.`);
    return;
  }

  backupTask = cron.schedule(expr, async () => {
    console.log(`[CoolWP Cron] 🕑 Zamanlanmış yedek başlatılıyor (${expr})...`);
    await runDailyBackups().catch(console.error);
    await enforceBackupRetention().catch((err) =>
      console.error("[CoolWP Cron] Saklama süresi/maksimum limit temizliği hatası:", err)
    );
  });
  console.log(`[CoolWP Cron] ✅ Otomatik yedekleme zamanlandı: "${expr}"`);
}

/**
 * Ayarlar > Güvenlik'te zamanlama/açık-kapalı/otomatik-temizleme değiştiğinde
 * çağrılır — `rescheduleBackupCron()` ile aynı desen.
 */
export async function rescheduleSecurityScanCron(): Promise<void> {
  if (securityScanTask) {
    securityScanTask.stop();
    securityScanTask = null;
  }

  const cfg = await getConfig();
  if (cfg.securityScanEnabled === "false") {
    console.log("[CoolWP Cron] Otomatik güvenlik taraması devre dışı (Ayarlar > Güvenlik'ten açılabilir).");
    return;
  }

  const expr = cfg.securityScanCron?.trim() || DEFAULT_SECURITY_SCAN_CRON;
  if (!cron.validate(expr)) {
    console.error(`[CoolWP Cron] Geçersiz güvenlik taraması cron ifadesi: "${expr}" — otomatik tarama devre dışı kaldı.`);
    return;
  }

  securityScanTask = cron.schedule(expr, async () => {
    console.log(`[CoolWP Cron] 🛡️ Zamanlanmış güvenlik taraması başlatılıyor (${expr})...`);
    const autoCleanDb = cfg.securityScanAutoCleanDb !== "false";
    await runAllSecurityScans("scheduled", autoCleanDb).catch(console.error);
  });
  console.log(`[CoolWP Cron] ✅ Otomatik güvenlik taraması zamanlandı: "${expr}"`);
}

export function registerCronJobs() {
  if (initialized) return;
  initialized = true;

  rescheduleBackupCron().catch(console.error);
  rescheduleSecurityScanCron().catch(console.error);

  // Her 5 dakikada bir site sağlık kontrolü
  cron.schedule("*/5 * * * *", async () => {
    await checkAllSites().catch(console.error);
  });

  // Her gece 03:00'de eski site_monitor (30 gün) ve activity_log (90 gün)
  // kayıtlarını temizle — retention olmadan bu tablolar süresiz büyür
  cron.schedule("0 3 * * *", async () => {
    try {
      const monitorDeleted = await pruneOldMonitorData(30);
      const activityDeleted = await pruneOldActivity(90);
      console.log(`[CoolWP Cron] 🧹 Temizlik: ${monitorDeleted} monitor, ${activityDeleted} aktivite kaydı silindi`);
    } catch (err) {
      console.error("[CoolWP Cron] Temizlik hatası:", err);
    }
  });

  // Her Pazar 04:00'de tüm domainlerin WHOIS (kalan süre + nameserver) bilgisini
  // topluca yenile — kredi tasarrufu için manuel yenilemenin yanında haftalık yeter
  cron.schedule("0 4 * * 0", async () => {
    try {
      const { ok, failed } = await refreshAllSitesDomainInfo();
      console.log(`[CoolWP Cron] 🌐 Domain WHOIS kontrolü: ${ok} başarılı, ${failed} başarısız`);
    } catch (err) {
      console.error("[CoolWP Cron] Domain WHOIS kontrolü hatası:", err);
    }
  });

  console.log("[CoolWP Cron] ✅ Cron joblar kayıt edildi (yedek: ayarlanabilir/varsayılan 02:00, güvenlik taraması: ayarlanabilir/varsayılan 03:30, monitor: her 5dk, temizlik: 03:00, domain WHOIS: Pazar 04:00)");
}
