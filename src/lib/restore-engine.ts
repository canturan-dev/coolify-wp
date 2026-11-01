/**
 * CoolWP Restore Engine
 * Google Drive'daki (veya lokal diskteki) yedeği indirip Paylaşımlı Hosting
 * Container'a geri yükler.
 *
 * Faz 20 kod temizliği: eski "hostingMode: coolify" dalı kaldırıldı — tüm
 * siteler artık "shared" modda.
 *
 * Backup tiplerine göre akış:
 *   database → .sql indir → importSharedSiteDatabase
 *   files    → .tar.gz indir → importSharedSiteFiles
 *   full     → .tar.gz indir → içinden db.sql + files.tar.gz çıkar → her ikisini import et
 */

import { db } from "@/lib/db";
import { backup, wpSite } from "@/lib/db/schema";
import { siteDbName } from "@/lib/ssh";
import { importSharedSiteDatabase, importSharedSiteFiles } from "@/lib/shared-hosting";
import { downloadFromDriveToFile } from "@/lib/google-drive";
import { eq } from "drizzle-orm";
import * as fs from "fs/promises";
import * as path from "path";
import * as os from "os";
import { execFile } from "child_process";
import { promisify } from "util";

const execFileAsync = promisify(execFile);

export async function runRestore(backupId: string): Promise<void> {
  const lines: string[] = [];

  const safeLog = async (msg: string) => {
    lines.push(`[${new Date().toISOString()}] ${msg}`);
    await db.update(backup)
      .set({ restoreLog: lines.join("\n").slice(-30000) })
      .where(eq(backup.id, backupId))
      .catch(() => {});
  };

  try {
    await db.update(backup)
      .set({ restoreStatus: "running", restoreLog: "", restoreCompletedAt: null })
      .where(eq(backup.id, backupId));

    const [rec] = await db.select().from(backup).where(eq(backup.id, backupId));
    if (!rec) throw new Error(`Yedek bulunamadı: ${backupId}`);
    if (!rec.gdriveFileId && !rec.filePath) throw new Error("Bu yedeğin dosyası ne Drive'da ne lokalde bulunuyor");

    const [site] = await db.select().from(wpSite).where(eq(wpSite.id, rec.siteId));
    if (!site) throw new Error(`Site bulunamadı: ${rec.siteId}`);
    if (site.hostingMode !== "shared") {
      throw new Error(`Desteklenmeyen hostingMode: ${site.hostingMode} (yalnızca "shared" destekleniyor)`);
    }
    const dbName = site.dbName ?? siteDbName(site.domain);

    const tempDir = await fs.mkdtemp(path.join(os.tmpdir(), "coolwp-restore-"));

    try {
      await safeLog(`${site.domain} → ${rec.type} yedeği geri yükleniyor`);
      const ext = rec.type === "database" ? ".sql" : ".tar.gz";
      const archivePath = path.join(tempDir, `backup${ext}`);

      // Lokal kopya önce denenir; dosya diskte yoksa (silinmiş/volume dışı) ve
      // Drive kopyası varsa Drive'a düşülür — önceden doğrudan hata veriyordu.
      let localOk = false;
      if (rec.filePath) {
        await safeLog("Lokal yedek dosyası kopyalanıyor...");
        try {
          await fs.copyFile(rec.filePath, archivePath);
          localOk = true;
        } catch (e) {
          if (!rec.gdriveFileId) throw e;
          await safeLog(`Lokal yedek dosyası okunamadı (${e instanceof Error ? e.message : String(e)}), Google Drive kopyası kullanılacak`);
        }
      }
      if (!localOk) {
        await safeLog("Google Drive'dan yedek indiriliyor...");
        // Faz 28 — önceden tüm dosya önce belleğe (Buffer) alınıp SONRA diske
        // yazılıyordu; hem RAM baskısı yaratıyordu hem de indirme sırasında
        // hiçbir ilerleme logu görünmüyordu (kullanıcıya "donmuş" gibi
        // geliyordu). Artık doğrudan diske stream ediliyor + %20 aralıklarla
        // ilerleme loglanıyor.
        await downloadFromDriveToFile(rec.gdriveFileId!, archivePath,
          (pct) => safeLog(`İndirme ilerlemesi: %${pct}`));
      }
      const { size: archiveSize } = await fs.stat(archivePath);
      await safeLog(`Hazır: ${(archiveSize / 1024 / 1024).toFixed(2)} MB`);

      if (rec.type === "database") {
        await safeLog("Veritabanı geri yükleniyor...");
        await importSharedSiteDatabase(dbName, archivePath, safeLog);
        await safeLog("Veritabanı geri yükleme tamamlandı");

      } else if (rec.type === "files") {
        await safeLog("Dosyalar geri yükleniyor...");
        await importSharedSiteFiles(site.domain, archivePath, safeLog);
        await safeLog("Dosya geri yükleme tamamlandı");

      } else if (rec.type === "full") {
        const extractDir = path.join(tempDir, "extracted");
        await fs.mkdir(extractDir);
        await safeLog("Tam yedek arşivi açılıyor (büyük yedeklerde bu adım birkaç dakika sürebilir)...");
        // execSync KULLANILMIYOR — event loop'u bloke eder (Faz 26'da
        // backup-engine.ts'te düzeltilmişti, restore-engine.ts gözden kaçmıştı).
        await execFileAsync("tar", ["-xzf", archivePath, "-C", extractDir]);

        const dbPath = path.join(extractDir, "db.sql");
        const filesPath = path.join(extractDir, "files.tar.gz");

        await safeLog("Veritabanı geri yükleniyor...");
        await importSharedSiteDatabase(dbName, dbPath, safeLog);

        await safeLog("Dosyalar geri yükleniyor...");
        await importSharedSiteFiles(site.domain, filesPath, safeLog);

        await safeLog("Tam yedek geri yükleme tamamlandı");
      }

      await db.update(backup)
        .set({ restoreStatus: "completed", restoreLog: lines.join("\n"), restoreCompletedAt: new Date() })
        .where(eq(backup.id, backupId));

    } finally {
      await fs.rm(tempDir, { recursive: true, force: true }).catch(() => {});
    }

  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    await safeLog(`HATA: ${msg}`);
    await db.update(backup)
      .set({ restoreStatus: "failed", restoreLog: lines.join("\n"), restoreCompletedAt: new Date() })
      .where(eq(backup.id, backupId))
      .catch(() => {});
  }
}
