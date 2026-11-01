export const dynamic = 'force-dynamic';

import { NextResponse } from "next/server";
import { testConnection, listWordPressSites, PleskConnectionSchema, type PleskConnection } from "@/lib/ssh";
import { db } from "@/lib/db";
import { migrationJob, wpSite } from "@/lib/db/schema";
import { migratePleskSiteToSharedStack, getHostingStackInfo } from "@/lib/shared-hosting";
import { normalizeDomain } from "@/lib/domain";
import { eq, desc } from "drizzle-orm";
import { requireAuth, requirePermission, HttpError } from "@/lib/rbac";
import { logActivity } from "@/lib/activity";

// ─── Concurrency Limiter ──────────────────────────────────────────────────────
// Aynı anda en fazla MAX_CONCURRENT migrasyon çalışır; kalanlar sırada bekler.
// Geçersiz env değeri (NaN/0) olursa `running < NaN` hep false → tüm işler sonsuza dek kuyrukta kalıyordu
const MAX_CONCURRENT_RAW = Number(process.env.MIGRATION_CONCURRENCY ?? "3");
const MAX_CONCURRENT = Number.isFinite(MAX_CONCURRENT_RAW) && MAX_CONCURRENT_RAW >= 1 ? MAX_CONCURRENT_RAW : 3;
let running = 0;
const queue: Array<() => void> = [];
// Bu süreçte kuyrukta bekleyen/çalışan job'lar — stale temizliği bunlara dokunmamalı
const activeJobIds = new Set<string>();

function acquireSlot(): Promise<void> {
  return new Promise((resolve) => {
    if (running < MAX_CONCURRENT) {
      running++;
      resolve();
    } else {
      queue.push(resolve);
    }
  });
}

function releaseSlot(): void {
  const next = queue.shift();
  if (next) {
    next(); // bir sonraki bekleyeni başlat (running sayacı değişmez)
  } else {
    running--;
  }
}

async function runMigrationQueued(params: Parameters<typeof runMigration>[0]): Promise<void> {
  activeJobIds.add(params.jobId);
  try {
    // pending → queued olarak işaretle
    await db
      .update(migrationJob)
      .set({ status: "queued" })
      .where(eq(migrationJob.id, params.jobId));

    await acquireSlot();

    try {
      // slot alındı → tekrar pending'e çek (adım göstergesi için)
      await db
        .update(migrationJob)
        .set({ status: "pending" })
        .where(eq(migrationJob.id, params.jobId));

      await runMigration(params);
    } finally {
      releaseSlot();
    }
  } finally {
    activeJobIds.delete(params.jobId);
  }
}

export async function POST(request: Request) {
  let ctx;
  try {
    ctx = await requireAuth();
    requirePermission(ctx, "migration.run");
  } catch (e) {
    if (e instanceof HttpError) return NextResponse.json({ error: e.message }, { status: e.status });
    throw e;
  }

  const body = await request.json();
  const parsed = PleskConnectionSchema.safeParse(body);

  if (!parsed.success) {
    return NextResponse.json({ error: "Geçersiz bağlantı bilgileri" }, { status: 400 });
  }

  const { action } = body as { action?: string };

  try {
    if (action === "test") {
      const ok = await testConnection(parsed.data);
      return NextResponse.json({ success: ok });
    }

    if (action === "list") {
      const sites = await listWordPressSites(parsed.data);
      return NextResponse.json({ sites });
    }

    if (action === "migrate") {
      const { sites } = body as {
        sites: Array<{ domain: string; path: string; dbName: string; dbUser: string; dbPassword: string; dbHost: string }>;
      };

      if (!sites?.length) {
        return NextResponse.json({ error: "Taşınacak site seçilmedi" }, { status: 400 });
      }

      const stack = await getHostingStackInfo();
      if (!stack) {
        return NextResponse.json(
          { error: "Paylaşımlı Hosting Container bağlı değil. Önce Ayarlar > Paylaşımlı Hosting sayfasından bağlayın." },
          { status: 400 }
        );
      }

      const jobs: Array<{ domain: string; jobId: string }> = [];

      // Önce TÜM siteleri doğrula — önceden döngü içinde doğrulandığı için geçersiz
      // bir domain, ondan önceki siteler zaten başlatılmışken 400 döndürüyordu.
      for (const site of sites) {
        // Plesk'ten gelen domain de normalize edilir (www farkı, büyük harf vb.)
        try {
          site.domain = normalizeDomain(site.domain);
        } catch {
          return NextResponse.json({ error: `Geçersiz domain: ${site.domain}` }, { status: 400 });
        }
        // path, uzak sunucuda tek tırnak içinde shell komutlarına (tar -C '...', cat '...') giriyor
        if (typeof site.path !== "string" || !site.path.startsWith("/") || /['\n\r\0]/.test(site.path)) {
          return NextResponse.json({ error: `Geçersiz site yolu: ${site.domain}` }, { status: 400 });
        }
      }

      for (const site of sites) {
        const jobId = crypto.randomUUID();
        const now = new Date();

        await db.insert(migrationJob).values({
          id: jobId,
          sourceDomain: site.domain,
          sourceHost: parsed.data.host,
          sourceUser: parsed.data.username,
          kind: "shared_migrate",
          status: "pending",
          progress: 0,
          createdAt: now,
        });

        jobs.push({ domain: site.domain, jobId });

        // Kuyruklu migrasyon başlat — max 3 aynı anda çalışır, kalanlar sırada bekler
        runMigrationQueued({ jobId, site, conn: parsed.data }).catch((err) =>
          console.error(`[Migration] ${site.domain} başarısız:`, err)
        );
      }

      await logActivity({ ctx, action: "migration.start", targetType: "system", targetLabel: `${jobs.length} site` });
      return NextResponse.json({ jobs });
    }

    return NextResponse.json({ error: "Geçersiz action" }, { status: 400 });
  } catch (error) {
    const message = error instanceof Error ? error.message : "SSH bağlantı hatası";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

export async function GET(request: Request) {
  try {
    requirePermission(await requireAuth(), "read");
  } catch (e) {
    if (e instanceof HttpError) return NextResponse.json({ error: e.message }, { status: e.status });
    throw e;
  }

  await markStaleJobsAsFailed();

  const { searchParams } = new URL(request.url);
  const jobId = searchParams.get("jobId");

  if (jobId) {
    const [job] = await db.select().from(migrationJob).where(eq(migrationJob.id, jobId));
    if (!job) return NextResponse.json({ error: "Job bulunamadı" }, { status: 404 });
    return NextResponse.json(job);
  }

  const jobs = await db.select().from(migrationJob).orderBy(desc(migrationJob.createdAt));
  return NextResponse.json(jobs);
}

export async function DELETE(request: Request) {
  try {
    requirePermission(await requireAuth(), "migration.run");
  } catch (e) {
    if (e instanceof HttpError) return NextResponse.json({ error: e.message }, { status: e.status });
    throw e;
  }

  const { searchParams } = new URL(request.url);
  const scope = searchParams.get("scope");
  const jobId = searchParams.get("jobId");

  if (scope === "failed") {
    await db.delete(migrationJob).where(eq(migrationJob.status, "failed"));
    return NextResponse.json({ success: true });
  }

  if (jobId) {
    await db.delete(migrationJob).where(eq(migrationJob.id, jobId));
    return NextResponse.json({ success: true });
  }

  return NextResponse.json({ error: "scope veya jobId gerekli" }, { status: 400 });
}

async function updateJob(jobId: string, fields: Partial<typeof migrationJob.$inferInsert>) {
  await db.update(migrationJob).set(fields).where(eq(migrationJob.id, jobId));
}

function formatJobLog(message: string) {
  return `[${new Date().toISOString()}] ${message}`;
}

async function appendJobLog(jobId: string, message: string) {
  const [job] = await db
    .select({ logs: migrationJob.logs })
    .from(migrationJob)
    .where(eq(migrationJob.id, jobId));

  const nextLogs = `${job?.logs ? `${job.logs}\n` : ""}${formatJobLog(message)}`.slice(-20000);
  await db.update(migrationJob).set({ logs: nextLogs }).where(eq(migrationJob.id, jobId));
}

async function markStaleJobsAsFailed() {
  const staleMinutesRaw = Number(process.env.MIGRATION_STALE_MINUTES ?? "15");
  const staleMinutes = Number.isFinite(staleMinutesRaw) && staleMinutesRaw > 0
    ? staleMinutesRaw
    : 15;
  const STALE_MS = staleMinutes * 60 * 1000;
  const now = Date.now();
  const jobs = await db.select().from(migrationJob);

  const stale = jobs.filter((job) => {
    if (job.status === "completed" || job.status === "failed") return false;
    // Bu süreçte hâlâ kuyrukta/çalışıyor → yarıda kalmamış; createdAt'e göre 15 dk
    // kuralı büyük sitelerde ve kuyrukta bekleyen işlerde canlı job'ları "failed" yapıyordu.
    if (activeJobIds.has(job.id)) return false;
    const createdAtMs = job.createdAt ? new Date(job.createdAt).getTime() : 0;
    return createdAtMs > 0 && now - createdAtMs > STALE_MS;
  });
  await Promise.all(
    stale.map((job) =>
      db
        .update(migrationJob)
        .set({
          status: "failed",
          errorMessage: "Migration işlemi yarıda kaldı (sunucu yeniden başladı veya worker kesildi)",
          completedAt: new Date(),
        })
        .where(eq(migrationJob.id, job.id))
    )
  );
}

async function runMigration(params: {
  jobId: string;
  site: { domain: string; path: string; dbName: string; dbUser: string; dbPassword: string; dbHost: string };
  conn: PleskConnection;
}) {
  const { jobId, site, conn } = params;

  try {
    await appendJobLog(jobId, `Migrasyon başlatıldı: ${site.domain} → Paylaşımlı Hosting Container`);
    await appendJobLog(jobId, `Site bilgileri — yol: ${site.path} | DB: ${site.dbName} | DB kullanıcı: ${site.dbUser} | DB host: ${site.dbHost}`);
    await updateJob(jobId, { status: "connecting", progress: 10 });
    await appendJobLog(jobId, `Plesk SSH bağlantısı hazırlanıyor (host: ${conn.host}:${conn.port ?? 22}, kullanıcı: ${conn.username ?? "root"})`);

    await updateJob(jobId, { status: "deploying", progress: 20 });
    await appendJobLog(jobId, "Paylaşımlı hosting stack hazırlanıyor (OLS vhost + shared MySQL)");

    let lastProgress = 20;
    const result = await migratePleskSiteToSharedStack({
      domain: site.domain,
      plesk: conn,
      pleskSite: site,
      onLog: async (m) => {
        await appendJobLog(jobId, m);
        // Log içeriğine göre kaba ilerleme tahmini (adım isimleri importIntoSharedStack ile eşleşir)
        if (m.includes("dışa aktarılıyor")) lastProgress = Math.max(lastProgress, 30);
        else if (m.includes("içe aktarıldı")) lastProgress = Math.max(lastProgress, 55);
        else if (m.includes("vhost oluşturuldu")) lastProgress = Math.max(lastProgress, 65);
        else if (m.includes("wp-content dosyaları içe aktarıldı")) lastProgress = Math.max(lastProgress, 80);
        else if (m.includes("wp-config.php oluşturuldu")) lastProgress = Math.max(lastProgress, 90);
        else if (m.includes("Traefik domain routing")) lastProgress = Math.max(lastProgress, 95);
        await updateJob(jobId, {
          status: lastProgress < 55 ? "copying_db" : lastProgress < 90 ? "copying_files" : "updating_urls",
          progress: lastProgress,
        }).catch(() => {});
      },
    });

    // Siteyi DB'ye kaydet (domain zaten varsa güncelle) — Paylaşımlı Container modunda
    const stack = await getHostingStackInfo();
    const siteId = crypto.randomUUID();
    const now = new Date();
    const inserted = await db.insert(wpSite).values({
      id: siteId,
      name: site.domain,
      domain: site.domain,
      coolifyServiceId: stack?.serviceUuid ?? null,
      coolifyProjectId: null,
      status: "active",
      dbName: result.dbName,
      hostingMode: "shared",
      createdAt: now,
      updatedAt: now,
    }).onConflictDoUpdate({
      target: wpSite.domain,
      set: {
        coolifyServiceId: stack?.serviceUuid ?? null,
        status: "active",
        dbName: result.dbName,
        hostingMode: "shared",
        updatedAt: now,
      },
    }).returning({ id: wpSite.id });
    const finalSiteId = inserted[0]?.id ?? siteId;
    await appendJobLog(jobId, `Site kaydı oluşturuldu/güncellendi: ${finalSiteId}`);

    await updateJob(jobId, { status: "completed", progress: 100, siteId: finalSiteId, completedAt: new Date() });
    await appendJobLog(jobId, "Migrasyon başarıyla tamamlandı");
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Bilinmeyen hata";
    await appendJobLog(jobId, `HATA: ${msg}`).catch(() => {});
    try {
      await updateJob(jobId, { status: "failed", errorMessage: msg, completedAt: new Date() });
    } catch (updateErr) {
      console.error(`[Migration] ${site.domain} failed job update hatası:`, updateErr);
      console.error(`[Migration] ${site.domain} asıl hata: ${msg}`);
    }
  }
}
