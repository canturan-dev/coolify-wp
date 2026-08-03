export const dynamic = "force-dynamic";

import { auth } from "@/lib/auth";
import { db } from "@/lib/db";
import { siteMonitor, wpSite } from "@/lib/db/schema";
import { checkSite } from "@/lib/site-monitor";
import { eq, desc } from "drizzle-orm";
import { headers } from "next/headers";
import { NextResponse } from "next/server";

type Ctx = { params: Promise<{ siteId: string }> };

/** Belirli bir sitenin son monitor kaydını döner */
export async function GET(_req: Request, { params }: Ctx) {
  const session = await auth.api.getSession({ headers: await headers() });
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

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
  const session = await auth.api.getSession({ headers: await headers() });
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const { siteId } = await params;

  const [site] = await db
    .select({ id: wpSite.id, domain: wpSite.domain })
    .from(wpSite)
    .where(eq(wpSite.id, siteId))
    .limit(1);

  if (!site) return NextResponse.json({ error: "Site bulunamadı" }, { status: 404 });

  await checkSite(site);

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

  return NextResponse.json(updated ?? { error: "Kontrol başarısız" });
}
