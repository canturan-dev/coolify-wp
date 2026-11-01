/**
 * CoolWP Backup Engine — Paylaşımlı Hosting Container (OpenLiteSpeed)
 *
 * Faz 20 kod temizliği: eski "hostingMode: coolify" (site-başına-container)
 * dalı tamamen kaldırıldı — tüm siteler artık "shared" modda, o dal hiç
 * çalışmıyordu (findContainer "wordpress" adlı container bulamıyordu).
 *
 * Akış:
 *   1. DB: shared MySQL container'da `site.dbName` veritabanının dump'ı alınır
 *      (exportSharedSiteDatabase — resolveSharedMysqlContainer ile canlı
 *      container adı + cfg.mysqlUser/mysqlPassword kullanılır)
 *   2. Dosyalar: OpenLiteSpeed container'ında `olsDocRoot(domain)` (site'ın
 *      vhost dizini) tar.gz olarak arşivlenir (exportSharedSiteFiles)
 *   3. "full" yedek için ikisi tek arşivde birleştirilir
 *   4. Opsiyonel: Google Drive'a yükle, eski yedekleri temizle
 *   5. Kalıcı depolama: yedek dosyası `LOCAL_BACKUP_DIR`'a (Docker volume,
 *      `coolwp-backups`) kopyalanır — kullanıcı "lokal de tut" seçtiyse
 *      VEYA Drive hiç yapılandırılmadıysa (aksi halde ne Drive'da ne lokalde
 *      dosya kalır, tempDir her zaman finally'de silinir).
 */

import { db } from "@/lib/db";
import { backup, wpSite } from "@/lib/db/schema";
import { siteDbName } from "@/lib/ssh";
import { exportSharedSiteDatabase, exportSharedSiteFiles } from "@/lib/shared-hosting";
import { uploadToDrive, deleteFromDrive, isDriveConfigured } from "@/lib/google-drive";
import { getConfig } from "@/lib/config";
import { eq, and, desc, inArray } from "drizzle-orm";
import { sendAlert } from "@/lib/alerts";
import { randomBytes } from "crypto";
import * as fs from "fs/promises";
import * as path from "path";
import * as os from "os";
import { execFile } from "child_process";
import { promisify } from "util";

const execFileAsync = promisify(execFile);

// docker-compose.allinone.yml'de "coolwp-backups" volume'u buraya mount edilir —
// container redeploy olsa da kalıcı kalır (os.tmpdir() aksine).
const LOCAL_BACKUP_DIR = "/app/data/backups";

// Faz 21 — donma fix'i: SSH/Drive katmanlarındaki iç timeout'lar (60/45 dk) bir
// yerde beklenmedik şekilde devreye girmezse, TÜM işlemi saran bu son çare
// (watchdog) her koşulda bir üst sınır koyar — "1 saat geçti, ne hata ne sonuç"
// durumu artık mümkün değil, en fazla bu süre sonra net bir hatayla düşer.
const BACKUP_WATCHDOG_MS = 2 * 60 * 60 * 1000; // 2 saat

export interface BackupOptions {
  siteId: string;
  type: "database" | "files" | "full";
  isAutoBackup?: boolean;
  /** true ise (veya Drive yapılandırılı değilse) yedek LOCAL_BACKUP_DIR'a da/sadece kopyalanır */
  keepLocal?: boolean;
}

function withTimeout<T>(promise: Promise<T>, ms: number, label: string): Promise<T> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(
      () => reject(new Error(`${label} zaman aşımına uğradı (${Math.round(ms / 60000)} dk) — işlem askıda kaldı, muhtemel sebepler: SSH/Docker bağlantı sorunu veya Google Drive yükleme kopması`)),
      ms
    );
    promise.then(
      (v) => { clearTimeout(timer); resolve(v); },
      (e) => { clearTimeout(timer); reject(e); }
    );
  });
}

/** Verilen site için yedek alır, Google Drive'a yükler */
export async function runBackup(options: BackupOptions): Promise<string> {
  const { siteId, type, isAutoBackup = false, keepLocal = false } = options;

  const site = await db.query.wpSite.findFirst({ where: eq(wpSite.id, siteId) });
  if (!site) throw new Error(`Site bulunamadı: ${siteId}`);
  if (site.hostingMode !== "shared") {
    throw new Error(`Desteklenmeyen hostingMode: ${site.hostingMode} (yalnızca "shared" destekleniyor)`);
  }
  const dbName = site.dbName ?? siteDbName(site.domain);

  const backupId = randomBytes(16).toString("hex");
  const now = new Date();

  await db.insert(backup).values({
    id: backupId,
    siteId,
    type,
    status: "running",
    isAutoBackup,
    createdAt: now,
    logs: "",
  });

  // Canlı ilerleme logu — Yedekler sayfasında gösterilir, donma/hata teşhisinde kritik
  // (önceki hâlde bu callback'ler hiç kullanılmıyordu, arayüzde hiç iz kalmıyordu).
  const lines: string[] = [];
  const appendLog = async (msg: string) => {
    lines.push(`[${new Date().toISOString()}] ${msg}`);
    await db.update(backup)
      .set({ logs: lines.join("\n").slice(-30000) })
      .where(eq(backup.id, backupId))
      .catch(() => {});
  };

  const tempDir = await fs.mkdtemp(path.join(os.tmpdir(), "coolwp-backup-"));

  const performBackup = async (): Promise<{ localPath: string | null; sizeBytes: number; gdriveResult: Awaited<ReturnType<typeof uploadToDrive>> | null }> => {
    const timestamp = now.toISOString().replace(/[:.]/g, "-").slice(0, 19);
    const safeDomain = site.domain.replace(/[^a-z0-9]/gi, "_");

    let finalArchivePath: string;

    if (type === "database") {
      finalArchivePath = path.join(tempDir, `${safeDomain}_db_${timestamp}.sql`);
      await appendLog(`Veritabanı dump başlatılıyor: ${dbName}`);
      await exportSharedSiteDatabase(dbName, finalArchivePath, appendLog);
    } else if (type === "files") {
      finalArchivePath = path.join(tempDir, `${safeDomain}_files_${timestamp}.tar.gz`);
      await appendLog(`Dosya arşivleme başlatılıyor: ${site.domain}`);
      await exportSharedSiteFiles(site.domain, finalArchivePath, appendLog);
    } else {
      // full: DB + dosyaları ayrı al, tek arşivde birleştir
      const dbPath = path.join(tempDir, "db.sql");
      const filesPath = path.join(tempDir, "files.tar.gz");

      await appendLog(`Veritabanı dump başlatılıyor: ${dbName}`);
      await exportSharedSiteDatabase(dbName, dbPath, appendLog);
      await appendLog(`Dosya arşivleme başlatılıyor: ${site.domain}`);
      await exportSharedSiteFiles(site.domain, filesPath, appendLog);

      finalArchivePath = path.join(tempDir, `${safeDomain}_full_${timestamp}.tar.gz`);
      await appendLog("DB + dosyalar tek arşivde birleştiriliyor (büyük sitelerde bu adım birkaç dakika sürebilir)...");
      // execSync KULLANILMIYOR — event loop'u tamamen bloke eder (büyük
      // arşivlerde bu, backup bitene kadar PANELİN TAMAMINI, tüm kullanıcılar
      // için, yanıtsız hale getirir). execFile (async, shell'siz) kullanılıyor.
      await execFileAsync("tar", ["-czf", finalArchivePath, "-C", tempDir, "db.sql", "files.tar.gz"]);
    }

    const stat = await fs.stat(finalArchivePath);
    const archiveName = path.basename(finalArchivePath);
    await appendLog(`Arşiv hazır: ${archiveName} (${(stat.size / 1024 / 1024).toFixed(2)} MB)`);

    const driveOk = await isDriveConfigured();
    let gdriveResult = null;
    if (driveOk) {
      gdriveResult = await uploadToDrive(finalArchivePath, archiveName, undefined, appendLog);
    }

    // Lokal kalıcı kopya: kullanıcı istediyse VEYA Drive yapılandırılı değilse
    // (aksi halde dosya hiçbir yerde kalıcı olarak durmaz — tempDir siliniyor)
    let localPath: string | null = null;
    if (keepLocal || !driveOk) {
      await fs.mkdir(LOCAL_BACKUP_DIR, { recursive: true });
      localPath = path.join(LOCAL_BACKUP_DIR, `${backupId}_${archiveName}`);
      await fs.copyFile(finalArchivePath, localPath);
      await appendLog(`Sunucuya (lokal) kopyalandı: ${localPath}`);
    }

    return { localPath, sizeBytes: stat.size, gdriveResult };
  };

  try {
    const backupPromise = performBackup();

    // Faz 21 kod incelemesi (testing agent): watchdog (2 saat) devreye girip status'u
    // "failed" yaparsa, arka planda hâlâ çalışan performBackup() sonunda BAŞARILI
    // olursa (Drive'a dosya yüklenmiş olabilir) bu sonuç sessizce kaybolmasın —
    // en azından Drive fileId'sini loga yazalım ki manuel temizlenebilsin.
    backupPromise.then(
      async (result) => {
        const [current] = await db.select().from(backup).where(eq(backup.id, backupId));
        if (current?.status === "failed" && result.gdriveResult) {
          console.warn(
            `[CoolWP Backup] ⚠️ Watchdog zaman aşımından SONRA tamamlanan yedek — ` +
            `Drive'da sahipsiz dosya kaldı: ${result.gdriveResult.fileId} (backup ${backupId}, ${site.domain})`
          );
          await appendLog(
            `UYARI: Zaman aşımından sonra yükleme tamamlandı — Drive'da sahipsiz dosya: ${result.gdriveResult.fileId} (${result.gdriveResult.webViewLink}). Gerekirse manuel silin.`
          );
        }
      },
      () => {}
    ).catch(() => {});

    const { localPath, sizeBytes, gdriveResult } = await withTimeout(backupPromise, BACKUP_WATCHDOG_MS, "Yedekleme");

    await appendLog("Yedekleme tamamlandı");
    await db
      .update(backup)
      .set({
        status: "completed",
        filePath: localPath,
        sizeBytes,
        gdriveFileId: gdriveResult?.fileId,
        gdriveWebViewLink: gdriveResult?.webViewLink,
        gdriveDownloadLink: gdriveResult?.downloadLink,
        completedAt: new Date(),
      })
      .where(eq(backup.id, backupId));

    // Ayarlar > Yedekleme'de belirlenen saklama süresi/maksimum limit varsa
    // bu sitenin eski yedeklerini şimdi temizle (ana akışı bozmasın diye ayrı yutuluyor)
    await enforceBackupRetention(siteId).catch((e) =>
      console.error("[CoolWP Backup] Saklama süresi/limit temizliği hatası:", e)
    );

    return backupId;
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    await appendLog(`HATA: ${message}`);
    await db
      .update(backup)
      .set({ status: "failed", errorMessage: message, completedAt: new Date() })
      .where(eq(backup.id, backupId));

    // Başarısız yedek bildirimi
    sendAlert({
      event: "backupFailed",
      title: "Yedek başarısız",
      body: `${site.domain} · ${type} · ${message.slice(0, 200)}`,
      level: "error",
    }).catch(() => {});

    throw err;
  } finally {
    // Geçici dosyaları temizle
    await fs.rm(tempDir, { recursive: true, force: true }).catch(() => {});
  }
}

/** Tüm aktif Coolify sitelerini yedekler (cron için) */
export async function runDailyBackups() {
  const sites = await db
    .select()
    .from(wpSite)
    // "error" da dahil: site-monitor HTTP kontrolü başarısız olan siteyi "error"
    // yapıyor — sadece "active" filtrelemek, geçici olarak erişilemeyen (ya da
    // HEAD'e yanıt vermeyen) sitelerin otomatik yedeğini sessizce ATLIYORDU.
    .where(inArray(wpSite.status, ["active", "error"]));

  console.log(`[CoolWP Cron] Günlük yedek başlatılıyor: ${sites.length} site`);

  for (const site of sites) {
    if (site.hostingMode !== "shared") {
      console.log(`[CoolWP Cron] ⏭ ${site.domain} shared modda değil, atlandı`);
      continue;
    }
    try {
      await runBackup({ siteId: site.id, type: "full", isAutoBackup: true });
      console.log(`[CoolWP Cron] ✅ ${site.domain} yedeklendi`);
    } catch (err) {
      console.error(`[CoolWP Cron] ❌ ${site.domain} yedek başarısız:`, err);
    }
  }
}

/**
 * Ayarlar > Yedekleme'de belirlenen saklama süresi (gün) ve/veya maksimum
 * yedek sayısı limitini uygular — süresi geçen VEYA limiti aşan TAMAMLANMIŞ
 * yedekleri (lokal dosya + Drive dosyası + DB satırı) siler. `siteId`
 * verilmezse TÜM siteler için çalışır (nightly cron temizliği); verilirse
 * sadece o site için (her manuel/otomatik yedek sonrası anında uygulanır).
 *
 * Başka bir panel/makineden içe aktarılmış (`importedFromDrive`) yedeklerin
 * gerçek Drive dosyasına DOKUNULMAZ — sadece bu panelin yerel referansı
 * kaldırılır (DELETE /api/backup/[id] ile aynı güvenlik kuralı, Faz 22).
 */
export async function enforceBackupRetention(siteId?: string): Promise<void> {
  const cfg = await getConfig();
  const retentionDays = parseInt(cfg.backupRetentionDays || "0", 10) || 0;
  const maxCount = parseInt(cfg.backupMaxCount || "0", 10) || 0;
  if (retentionDays <= 0 && maxCount <= 0) return; // sınırsız — hiçbir şey silinmez

  const siteIds = siteId
    ? [siteId]
    : (await db.select({ id: wpSite.id }).from(wpSite)).map((s) => s.id);

  for (const sid of siteIds) {
    const rows = await db
      .select()
      .from(backup)
      // importedFromDrive (başka panelin) yedekleri hariç: bunların satırı silinse
      // bile Drive dosyasına dokunulmadığı için backup-sync 60sn sonra yeniden içe
      // aktarıyor → her temizlikte sil/geri-ekle döngüsü ve limitin yanlış sayılması.
      .where(and(eq(backup.siteId, sid), eq(backup.status, "completed"), eq(backup.importedFromDrive, false)))
      .orderBy(desc(backup.createdAt));

    const toDelete = new Map<string, typeof rows[number]>();

    if (retentionDays > 0) {
      const cutoff = new Date(Date.now() - retentionDays * 86_400_000);
      for (const r of rows) {
        if (r.createdAt < cutoff) toDelete.set(r.id, r);
      }
    }
    if (maxCount > 0 && rows.length > maxCount) {
      for (const r of rows.slice(maxCount)) toDelete.set(r.id, r);
    }
    if (toDelete.size === 0) continue;

    for (const rec of toDelete.values()) {
      if (rec.filePath) await fs.unlink(rec.filePath).catch(() => {});
      if (rec.gdriveFileId && !rec.importedFromDrive) {
        await deleteFromDrive(rec.gdriveFileId).catch(() => {});
      }
      await db.delete(backup).where(eq(backup.id, rec.id)).catch(() => {});
    }
    console.log(`[CoolWP Retention] Site ${sid}: ${toDelete.size} eski yedek temizlendi (saklama süresi/maksimum limit).`);
  }
}
