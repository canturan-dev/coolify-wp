import { db } from "@/lib/db";
import { siteMonitor, wpSite } from "@/lib/db/schema";
import { eq, desc, lt, gte, and } from "drizzle-orm";
import { randomBytes } from "crypto";
import { sendAlert } from "@/lib/alerts";

const SLOW_THRESHOLD_MS = 3000;
const TIMEOUT_MS = 10000;

/** Tek bir siteyi HTTP ping ile kontrol eder */
export async function checkSite(site: { id: string; domain: string }) {
  const url = `https://${site.domain}`;
  const start = Date.now();
  let statusCode: number | null = null;
  let status: "up" | "down" | "slow" = "down";

  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);

    let res = await fetch(url, {
      method: "HEAD",
      signal: controller.signal,
      redirect: "follow",
    });
    // Bazı sunucular/eklentiler HEAD'i desteklemiyor (405/501) — site aslında
    // ayakta olduğu halde "down" sayılmasın diye GET ile tekrar dene.
    if (res.status === 405 || res.status === 501) {
      res = await fetch(url, { method: "GET", signal: controller.signal, redirect: "follow" });
      res.body?.cancel().catch(() => {});
    }
    clearTimeout(timer);

    statusCode = res.status;
    const elapsed = Date.now() - start;

    if (res.ok || (statusCode >= 300 && statusCode < 400)) {
      status = elapsed > SLOW_THRESHOLD_MS ? "slow" : "up";
    } else {
      status = "down";
    }
  } catch {
    status = "down";
  }

  const responseTimeMs = Date.now() - start;

  // Önceki durumu al (bildirim state transition için)
  const [prev] = await db
    .select({ status: siteMonitor.status })
    .from(siteMonitor)
    .where(eq(siteMonitor.siteId, site.id))
    .orderBy(desc(siteMonitor.checkedAt))
    .limit(1);

  await db.insert(siteMonitor).values({
    id: randomBytes(16).toString("hex"),
    siteId: site.id,
    status,
    responseTimeMs,
    statusCode: statusCode ?? undefined,
    checkedAt: new Date(),
  });

  // wp_site.status'u güncelle
  const wpStatus = status === "down" ? "error" : "active";
  await db
    .update(wpSite)
    .set({ status: wpStatus, updatedAt: new Date() })
    .where(eq(wpSite.id, site.id));

  // State transition bildirimleri (down/up geçişleri) — sadece durum DEĞİŞTİĞİNDE
  if (prev?.status && prev.status !== status) {
    if (status === "down") {
      sendAlert({
        event: "siteDown",
        title: "Site erişilemez",
        body: `${site.domain} — HTTP ${statusCode ?? "yok"} · ${responseTimeMs}ms`,
        level: "error",
        url: `https://${site.domain}`,
      }).catch(() => {});
    } else if (prev.status === "down" && (status === "up" || status === "slow")) {
      sendAlert({
        event: "siteRecovered",
        title: "Site tekrar çevrimiçi",
        body: `${site.domain} — HTTP ${statusCode} · ${responseTimeMs}ms`,
        level: "info",
        url: `https://${site.domain}`,
      }).catch(() => {});
    }
  }

  return { siteId: site.id, domain: site.domain, status, responseTimeMs, statusCode };
}

/** Tüm aktif siteleri kontrol eder */
export async function checkAllSites() {
  const sites = await db
    .select({ id: wpSite.id, domain: wpSite.domain })
    .from(wpSite);

  console.log(`[CoolWP Monitor] ${sites.length} site kontrol ediliyor`);

  const results = await Promise.allSettled(sites.map(checkSite));

  const summary = results.map((r, i) =>
    r.status === "fulfilled"
      ? `✅ ${r.value.domain}: ${r.value.status} (${r.value.responseTimeMs}ms)`
      : `❌ ${sites[i].domain}: hata`
  );
  console.log("[CoolWP Monitor] Sonuçlar:\n" + summary.join("\n"));

  return results;
}

/** Son N saat içindeki monitor kayıtlarını döner */
export async function getRecentMonitorData(siteId: string, hours = 24) {
  const since = new Date(Date.now() - hours * 60 * 60 * 1000);

  return db
    .select()
    .from(siteMonitor)
    .where(and(eq(siteMonitor.siteId, siteId), gte(siteMonitor.checkedAt, since)))
    .orderBy(siteMonitor.checkedAt);
}

/**
 * `site_monitor` tablosu her 5 dakikada bir site başına 1 satır ekliyor —
 * retention/temizleme olmadan süresiz büyür (10 site × günde 288 kayıt ×
 * yıllarca çalışan bir panel → milyonlarca satır). Eski kayıtları siler.
 */
export async function pruneOldMonitorData(keepDays = 30): Promise<number> {
  const cutoff = new Date(Date.now() - keepDays * 24 * 60 * 60 * 1000);
  const deleted = await db.delete(siteMonitor).where(lt(siteMonitor.checkedAt, cutoff)).returning({ id: siteMonitor.id });
  return deleted.length;
}
