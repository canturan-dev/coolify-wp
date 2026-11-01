export const dynamic = 'force-dynamic';

import { db } from "@/lib/db";
import { backup, wpSite } from "@/lib/db/schema";
import { runBackup } from "@/lib/backup-engine";
import { isDriveConfigured } from "@/lib/google-drive";
import { syncRemoteDriveBackups } from "@/lib/backup-sync";
import { eq, desc } from "drizzle-orm";
import { NextResponse } from "next/server";
import { z } from "zod";
import { requireAuth, requirePermission, HttpError } from "@/lib/rbac";
import { logActivity } from "@/lib/activity";

const triggerSchema = z.object({
  siteId: z.string(),
  type: z.enum(["database", "files", "full"]).default("full"),
  keepLocal: z.boolean().optional().default(false),
});

export async function GET(req: Request) {
  try {
    requirePermission(await requireAuth(), "read");
  } catch (e) {
    if (e instanceof HttpError) return NextResponse.json({ error: e.message }, { status: e.status });
    throw e;
  }

  // Çapraz panel görünürlüğü (Faz 22): önce Drive'daki "CoolWP Backups" klasörünü
  // tarayıp bu panelde eşleşen siteleri bulan yedekleri yerel `backup` tablosuna
  // içe aktar. Hata olursa (Drive geçici erişilemez vb.) sessizce yut — bu
  // sayfanın normal yüklenmesini engellememeli.
  const force = new URL(req.url).searchParams.get("sync") === "1";
  let unmatchedRemote: Awaited<ReturnType<typeof syncRemoteDriveBackups>>["unmatched"] = [];
  try {
    unmatchedRemote = (await syncRemoteDriveBackups(force)).unmatched;
  } catch (e) {
    console.error("[api/backup] Drive senkronizasyon hatası:", e);
  }

  const backups = await db
    .select({
      id: backup.id,
      siteId: backup.siteId,
      siteName: wpSite.name,
      siteDomain: wpSite.domain,
      type: backup.type,
      status: backup.status,
      sizeBytes: backup.sizeBytes,
      gdriveFileId: backup.gdriveFileId,
      gdriveWebViewLink: backup.gdriveWebViewLink,
      gdriveDownloadLink: backup.gdriveDownloadLink,
      isAutoBackup: backup.isAutoBackup,
      importedFromDrive: backup.importedFromDrive,
      createdAt: backup.createdAt,
      completedAt: backup.completedAt,
      errorMessage: backup.errorMessage,
      filePath: backup.filePath,
      logs: backup.logs,
      restoreStatus: backup.restoreStatus,
      restoreLog: backup.restoreLog,
      restoreCompletedAt: backup.restoreCompletedAt,
    })
    .from(backup)
    .leftJoin(wpSite, eq(backup.siteId, wpSite.id))
    .orderBy(desc(backup.createdAt))
    .limit(100);

  return NextResponse.json({
    backups,
    driveConfigured: await isDriveConfigured(),
    // Bu panelde eşleşen bir site bulunamayan (başka bir panelde yönetilen
    // domain'e ait) Drive yedekleri — salt-okunur gösterim için.
    unmatchedRemote: unmatchedRemote.map((f) => ({
      fileId: f.fileId,
      name: f.name,
      domainGuess: f.safeDomain,
      type: f.type,
      sizeBytes: f.sizeBytes,
      webViewLink: f.webViewLink,
      createdAt: f.createdAt,
    })),
  });
}

export async function POST(req: Request) {
  let ctx;
  try {
    ctx = await requireAuth();
    requirePermission(ctx, "backup.write");
  } catch (e) {
    if (e instanceof HttpError) return NextResponse.json({ error: e.message }, { status: e.status });
    throw e;
  }

  const body = await req.json().catch(() => null);
  const parsed = triggerSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Geçersiz veri" }, { status: 400 });
  }

  const { siteId, type, keepLocal } = parsed.data;

  // runBackup bu kontrolleri arka planda yapıp hata fırlatıyordu — istek ise yine
  // "Yedek başlatıldı" (200) dönüp aktiviteye başarılı kayıt düşüyordu.
  const [site] = await db.select({ hostingMode: wpSite.hostingMode }).from(wpSite).where(eq(wpSite.id, siteId));
  if (!site) return NextResponse.json({ error: "Site bulunamadı" }, { status: 404 });
  if (site.hostingMode !== "shared") {
    return NextResponse.json({ error: "Yedekleme yalnızca Paylaşımlı Hosting siteleri için destekleniyor" }, { status: 400 });
  }

  // Arka planda çalıştır, hemen cevap dön
  runBackup({ siteId, type, isAutoBackup: false, keepLocal }).catch(console.error);
  await logActivity({ ctx, action: "backup.create", targetType: "site", targetId: siteId, targetLabel: type });

  return NextResponse.json({ ok: true, message: "Yedek başlatıldı" });
}
