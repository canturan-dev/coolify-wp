export const dynamic = 'force-dynamic';

import { auth } from "@/lib/auth";
import { db } from "@/lib/db";
import { siteMonitor, wpSite } from "@/lib/db/schema";
import { checkAllSites } from "@/lib/site-monitor";
import { eq, desc } from "drizzle-orm";
import { headers } from "next/headers";
import { NextResponse } from "next/server";

export async function GET(req: Request) {
  const session = await auth.api.getSession({ headers: await headers() });
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const { searchParams } = new URL(req.url);
  const siteId = searchParams.get("siteId");

  if (siteId) {
    // Belirli bir sitenin son 24 saatlik monitor geçmişi
    const since = new Date(Date.now() - 24 * 60 * 60 * 1000);
    const data = await db
      .select()
      .from(siteMonitor)
      .where(eq(siteMonitor.siteId, siteId))
      .orderBy(desc(siteMonitor.checkedAt))
      .limit(288); // 24 saat × 12 kontrol/saat = 288
    return NextResponse.json(data);
  }

  // Tüm siteleri getir (monitor kaydı olmasa bile listele)
  const allSites = await db
    .select({ id: wpSite.id, name: wpSite.name, domain: wpSite.domain })
    .from(wpSite);

  if (allSites.length === 0) return NextResponse.json([]);

  // Monitor kayıtları (en güncel)
  const monitorRows = await db
    .select({
      siteId: siteMonitor.siteId,
      status: siteMonitor.status,
      responseTimeMs: siteMonitor.responseTimeMs,
      statusCode: siteMonitor.statusCode,
      checkedAt: siteMonitor.checkedAt,
    })
    .from(siteMonitor)
    .orderBy(desc(siteMonitor.checkedAt))
    .limit(500);

  // Site başına son kaydı al
  const monitorMap = new Map<string, typeof monitorRows[number]>();
  for (const row of monitorRows) {
    if (!monitorMap.has(row.siteId)) monitorMap.set(row.siteId, row);
  }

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
  const session = await auth.api.getSession({ headers: await headers() });
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  // Manuel tetikleme
  checkAllSites().catch(console.error);
  return NextResponse.json({ ok: true, message: "Kontrol başlatıldı" });
}
