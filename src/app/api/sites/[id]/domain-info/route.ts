export const dynamic = "force-dynamic";

import { NextResponse } from "next/server";
import { requireAuth, requirePermission, HttpError } from "@/lib/rbac";
import { db } from "@/lib/db";
import { wpSite } from "@/lib/db/schema";
import { eq } from "drizzle-orm";
import { refreshSiteDomainInfo } from "@/lib/domscan";
import { logActivity } from "@/lib/activity";

type Ctx = { params: Promise<{ id: string }> };

function toResponse(site: typeof wpSite.$inferSelect) {
  let nameServers: string[] = [];
  try { nameServers = site.domainNameServers ? JSON.parse(site.domainNameServers) : []; } catch { /* eski/boş veri */ }
  const expiryDate = site.domainExpiryDate ? new Date(site.domainExpiryDate).toISOString() : null;
  const daysRemaining = expiryDate
    ? Math.round((new Date(expiryDate).getTime() - Date.now()) / (1000 * 60 * 60 * 24))
    : null;
  return {
    domain: site.domain,
    registrar: site.domainRegistrar,
    expiryDate,
    daysRemaining,
    nameServers,
    lastCheckedAt: site.domainLastCheckedAt ? new Date(site.domainLastCheckedAt).toISOString() : null,
    error: site.domainCheckError,
  };
}

/** Kayıtlı (cache'lenmiş) domain WHOIS bilgisini döner — canlı sorgu yapmaz (kredi tüketmez). */
export async function GET(_req: Request, { params }: Ctx) {
  try {
    await requireAuth();
    const { id } = await params;
    const [site] = await db.select().from(wpSite).where(eq(wpSite.id, id));
    if (!site) return NextResponse.json({ error: "Site bulunamadı" }, { status: 404 });
    return NextResponse.json(toResponse(site));
  } catch (e) {
    if (e instanceof HttpError) return NextResponse.json({ error: e.message }, { status: e.status });
    return NextResponse.json({ error: (e as Error).message }, { status: 500 });
  }
}

/** Canlı DomScan sorgusu tetikler ve kayıt/DB günceller (manuel "Yeniden Kontrol Et"). */
export async function POST(_req: Request, { params }: Ctx) {
  let ctx;
  try {
    ctx = await requireAuth();
    requirePermission(ctx, "site.write");
  } catch (e) {
    if (e instanceof HttpError) return NextResponse.json({ error: e.message }, { status: e.status });
    throw e;
  }

  const { id } = await params;
  const [site] = await db.select().from(wpSite).where(eq(wpSite.id, id));
  if (!site) return NextResponse.json({ error: "Site bulunamadı" }, { status: 404 });

  try {
    await refreshSiteDomainInfo(id);
    const [updated] = await db.select().from(wpSite).where(eq(wpSite.id, id));
    await logActivity({ ctx, action: "domain.check", targetType: "site", targetId: id, targetLabel: site.domain });
    return NextResponse.json(toResponse(updated));
  } catch (e) {
    const message = e instanceof Error ? e.message : "Domain kontrolü başarısız";
    return NextResponse.json({ error: message }, { status: 502 });
  }
}
