export const dynamic = 'force-dynamic';

import { db } from "@/lib/db";
import { siteMonitor, wpSite } from "@/lib/db/schema";
import { checkAllSites } from "@/lib/site-monitor";
import { and, eq, desc, gte } from "drizzle-orm";
import { NextResponse } from "next/server";
import { requireAuth, requirePermission, HttpError } from "@/lib/rbac";

export async function GET(req: Request) {
  try {
    requirePermission(await requireAuth(), "read");
  } catch (e) {
    if (e instanceof HttpError) return NextResponse.json({ error: e.message }, { status: e.status });
    throw e;
  }

  const { searchParams } = new URL(req.url);
  const siteId = searchParams.get("siteId");

  if (siteId) {
    // Belirli bir sitenin son 24 saatlik monitor geçmişi
    const since = new Date(Date.now() - 24 * 60 * 60 * 1000);
    const data = await db
      .select()
      .from(siteMonitor)
      .where(and(eq(siteMonitor.siteId, siteId), gte(siteMonitor.checkedAt, since)))
      .orderBy(desc(siteMonitor.checkedAt))
      .limit(288); // 24 saat × 12 kontrol/saat = 288
    return NextResponse.json(data);
  }

  // Tüm siteleri getir (monitor kaydı olmasa bile listele)
  const allSites = await db
    .select({ id: wpSite.id, name: wpSite.name, domain: wpSite.domain })
    .from(wpSite);

  if (allSites.length === 0) return NextResponse.json([]);

  // Site başına EN GÜNCEL kayıt (DISTINCT ON). Önceden tüm sitelerden yalnızca son
  // 500 kayıt çekiliyordu; site sayısı arttıkça bazı siteler "unknown" görünüyordu.
  const monitorRows = await db
    .selectDistinctOn([siteMonitor.siteId], {
      siteId: siteMonitor.siteId,
      status: siteMonitor.status,
      responseTimeMs: siteMonitor.responseTimeMs,
      statusCode: siteMonitor.statusCode,
      checkedAt: siteMonitor.checkedAt,
    })
    .from(siteMonitor)
    .orderBy(siteMonitor.siteId, desc(siteMonitor.checkedAt));

  const monitorMap = new Map(monitorRows.map((row) => [row.siteId, row]));

  // Her siteyi monitor verisiyle birleştir (kayıt yoksa unknown)
  const result = allSites.map((site) => {
    const m = monitorMap.get(site.id);
    return {
      siteId: site.id,
      siteName: site.name,
      siteDomain: site.domain,
      status: m?.status ?? "unknown",
      responseTimeMs: m?.responseTimeMs ?? null,
      statusCode: m?.statusCode ?? null,
      checkedAt: m?.checkedAt ?? null,
    };
  });

  return NextResponse.json(result);
}

export async function POST() {
  try {
    requirePermission(await requireAuth(), "monitor.write");
  } catch (e) {
    if (e instanceof HttpError) return NextResponse.json({ error: e.message }, { status: e.status });
    throw e;
  }

  // Manuel tetikleme
  checkAllSites().catch(console.error);
  return NextResponse.json({ ok: true, message: "Kontrol başlatıldı" });
}
