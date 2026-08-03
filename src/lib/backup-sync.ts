/**
 * CoolWP — Çapraz Panel Yedek Görünürlüğü (Faz 22)
 *
 * Bağlam: CoolWP birden fazla makinede/panelde kurulu olabilir, hepsi aynı
 * Google Drive hesabına ("CoolWP Backups" klasörü) yedek yüklüyor. Her panelin
 * kendi Postgres'i (kendi `backup` tablosu) olduğu için bir panel, başka bir
 * panelin aldığı yedeği normalde HİÇ görmez — Drive'da dosya var ama bu
 * panelin DB'sinde satır yok.
 *
 * Bu modül Drive'daki "CoolWP Backups" klasörünü tarar:
 *   - Dosya adından (safeDomain_type_timestamp.ext) domain + tür çıkarır.
 *   - Bu panelde o domain'e sahip bir site VARSA → normal bir `backup` satırı
 *     olarak içe aktarır (`importedFromDrive: true`). Böylece mevcut indirme/
 *     silme/geri-yükleme akışları HİÇ değişmeden bu yedekler için de çalışır.
 *   - Domain bu panelde yönetilmiyorsa → DB'ye yazılmaz, sadece "unmatched"
 *     olarak döndürülür (salt-okunur gösterim için).
 *
 * ÖNEMLİ ÖN KOŞUL: Bu mekanizma yalnızca TÜM panellerin Ayarlar > Google Drive
 * sekmesinde AYNI kimlik bilgisiyle (aynı servis hesabı JSON'u veya aynı
 * bağlı kişisel hesap) yapılandırılmış olması durumunda çalışır — Drive
 * kendisi paylaşılmıyorsa hiçbir kod bunu aşamaz.
 */
import { db } from "@/lib/db";
import { backup, wpSite } from "@/lib/db/schema";
import { listBackupFolderFiles, isDriveConfigured, type DriveBackupFile } from "@/lib/google-drive";
import { isNotNull } from "drizzle-orm";
import { randomBytes } from "crypto";

const FILENAME_RE = /^(.+)_(db|files|full)_(\d{4}-\d{2}-\d{2}T\d{2}-\d{2}-\d{2})\.(sql|tar\.gz)$/;
const TYPE_MAP: Record<string, "database" | "files" | "full"> = {
  db: "database",
  files: "files",
  full: "full",
};

/** backup-engine.ts'teki `safeDomain` üretimiyle BİREBİR aynı dönüşüm — eşleştirme
 *  bunun üzerine kurulu (domain'i geri "tahmin etmeye" çalışmıyoruz, aynı yönde
 *  dönüştürüp karşılaştırıyoruz). */
function safeDomainOf(domain: string): string {
  return domain.replace(/[^a-z0-9]/gi, "_");
}

export interface ParsedBackupFile {
  fileId: string;
  name: string;
  safeDomain: string;
  type: "database" | "files" | "full";
  createdAt: Date;
  sizeBytes: number | null;
  webViewLink: string;
  downloadLink: string;
}

function parseBackupFilename(f: DriveBackupFile): ParsedBackupFile | null {
  const m = FILENAME_RE.exec(f.name);
  if (!m) return null;
  const [, safeDomain, typeKey] = m;
  return {
    fileId: f.fileId,
    name: f.name,
    safeDomain,
    type: TYPE_MAP[typeKey],
    createdAt: new Date(f.createdTime),
    sizeBytes: f.size,
    webViewLink: f.webViewLink,
    downloadLink: `https://drive.google.com/uc?export=download&id=${f.fileId}`,
  };
}

// Her sayfa yüklemesinde/pollingde Drive'a istek atmamak için 60sn throttle.
const SYNC_THROTTLE_MS = 60_000;
let lastSyncAt = 0;
let cachedUnmatched: ParsedBackupFile[] = [];

/** Drive'ı tarar, eşleşen dosyaları bu panelin `backup` tablosuna içe aktarır,
 *  eşleşmeyenleri döner. `force` verilmezse 60sn'lik throttle uygulanır. */
export async function syncRemoteDriveBackups(force = false): Promise<{ unmatched: ParsedBackupFile[] }> {
  if (!force && Date.now() - lastSyncAt < SYNC_THROTTLE_MS) {
    return { unmatched: cachedUnmatched };
  }
  if (!(await isDriveConfigured())) {
    return { unmatched: [] };
  }

  const files = await listBackupFolderFiles();
  const parsed = files
    .map(parseBackupFilename)
    .filter((f): f is ParsedBackupFile => f !== null);

  lastSyncAt = Date.now();

  if (parsed.length === 0) {
    cachedUnmatched = [];
    return { unmatched: [] };
  }

  const existing = await db
    .select({ gdriveFileId: backup.gdriveFileId })
    .from(backup)
    .where(isNotNull(backup.gdriveFileId));
  const knownFileIds = new Set(existing.map((r) => r.gdriveFileId));

  const sites = await db.select({ id: wpSite.id, domain: wpSite.domain }).from(wpSite);
  const siteBySafeDomain = new Map(sites.map((s) => [safeDomainOf(s.domain), s.id]));

  const unmatched: ParsedBackupFile[] = [];

  for (const f of parsed) {
    if (knownFileIds.has(f.fileId)) continue;
    const siteId = siteBySafeDomain.get(f.safeDomain);
    if (!siteId) {
      unmatched.push(f);
      continue;
    }
    await db
      .insert(backup)
      .values({
        id: randomBytes(16).toString("hex"),
        siteId,
        type: f.type,
        status: "completed",
        sizeBytes: f.sizeBytes,
        gdriveFileId: f.fileId,
        gdriveWebViewLink: f.webViewLink,
        gdriveDownloadLink: f.downloadLink,
        isAutoBackup: false,
        importedFromDrive: true,
        logs: `Başka bir panel/makineden Google Drive üzerinden içe aktarıldı (dosya: ${f.name}).`,
        createdAt: f.createdAt,
        completedAt: f.createdAt,
      })
      .catch((e) => console.error("[backup-sync] İçe aktarma hatası:", e));
  }

  cachedUnmatched = unmatched;
  return { unmatched };
}
