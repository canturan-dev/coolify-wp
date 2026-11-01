export const dynamic = "force-dynamic";

import { db } from "@/lib/db";
import { siteMonitor, wpSite } from "@/lib/db/schema";
import { checkSite } from "@/lib/site-monitor";
import { eq, desc } from "drizzle-orm";
import { NextResponse } from "next/server";
import { requireAuth, requirePermission, HttpError } from "@/lib/rbac";

type Ctx = { params: Promise<{ siteId: string }> };

/** Belirli bir sitenin son monitor kaydını döner */
export async function GET(_req: Request, { params }: Ctx) {
  try {
    requirePermission(await requireAuth(), "read");
  } catch (e) {
    if (e instanceof HttpError) return NextResponse.json({ error: e.message }, { status: e.status });
    throw e;
  }

  const { siteId } = await params;
  const [latest] = await db
    .select({
      siteId: siteMonitor.siteId,
      siteName: wpSite.name,
      siteDomain: wpSite.domain,
      status: siteMonitor.status,
      responseTimeMs: siteMonitor.responseTimeMs,
      statusCode: siteMonitor.statusCode,
      checkedAt: siteMonitor.checkedAt,
    })
    .from(siteMonitor)
    .leftJoin(wpSite, eq(siteMonitor.siteId, wpSite.id))
    .where(eq(siteMonitor.siteId, siteId))
    .orderBy(desc(siteMonitor.checkedAt))
    .limit(1);

  if (!latest) return NextResponse.json({ error: "Kayıt bulunamadı" }, { status: 404 });
  return NextResponse.json(latest);
}

/** Belirli bir siteyi manuel kontrol eder */
export async function POST(_req: Request, { params }: Ctx) {
  try {
    requirePermission(await requireAuth(), "monitor.write");
  } catch (e) {
    if (e instanceof HttpError) return NextResponse.json({ error: e.message }, { status: e.status });
    throw e;
  }

  const { siteId } = await params;

  const [site] = await db
    .select({ id: wpSite.id, domain: wpSite.domain })
    .from(wpSite)
    .where(eq(wpSite.id, siteId))
    .limit(1);

  if (!site) return NextResponse.json({ error: "Site bulunamadı" }, { status: 404 });

  try {
    await checkSite(site);
  } catch (err) {
    return NextResponse.json({ error: err instanceof Error ? err.message : "Kontrol başarısız" }, { status: 500 });
  }

  // En güncel kaydı geri döndür
  const [updated] = await db
    .select({
      siteId: siteMonitor.siteId,
      siteName: wpSite.name,
      siteDomain: wpSite.domain,
      status: siteMonitor.status,
      responseTimeMs: siteMonitor.responseTimeMs,
      statusCode: siteMonitor.statusCode,
      checkedAt: siteMonitor.checkedAt,
    })
    .from(siteMonitor)
    .leftJoin(wpSite, eq(siteMonitor.siteId, wpSite.id))
    .where(eq(siteMonitor.siteId, siteId))
    .orderBy(desc(siteMonitor.checkedAt))
    .limit(1);

  if (!updated) return NextResponse.json({ error: "Kontrol başarısız" }, { status: 500 });
  return NextResponse.json(updated);
}
