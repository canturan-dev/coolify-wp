export const dynamic = "force-dynamic";

import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { wpSite } from "@/lib/db/schema";
import { eq } from "drizzle-orm";
import { requireAuth, requirePermission, HttpError } from "@/lib/rbac";
import { logActivity } from "@/lib/activity";
import { getConfig } from "@/lib/config";
import { runSecurityScan, runAllSecurityScans } from "@/lib/clamav";

/**
 * POST { siteId?: string }
 *   - siteId verilirse: sadece o site taranır
 *   - siteId verilmezse: TÜM siteler sırayla taranır (arka planda)
 */
export async function POST(req: Request) {
  let ctx;
  try {
    ctx = await requireAuth();
    requirePermission(ctx, "security.scan");
  } catch (e) {
    if (e instanceof HttpError) return NextResponse.json({ error: e.message }, { status: e.status });
    throw e;
  }

  const body = await req.json().catch(() => ({}));
  const { siteId } = body as { siteId?: string };
  const cfg = await getConfig();
  const autoCleanDb = cfg.securityScanAutoCleanDb !== "false";

  if (siteId) {
    const site = await db.query.wpSite.findFirst({ where: eq(wpSite.id, siteId) });
    if (!site) return NextResponse.json({ error: "Site bulunamadı" }, { status: 404 });

    const scanId = await runSecurityScan({ siteId, triggeredBy: "manual", autoCleanDb });
    await logActivity({
      ctx, action: "security.scan.start", targetType: "site",
      targetId: siteId, targetLabel: site.domain,
    });
    return NextResponse.json({ ok: true, scanId });
  }

  runAllSecurityScans("manual", autoCleanDb).catch((err) => console.error("[api/security/scan] Tümünü tarama hatası:", err));
  await logActivity({
    ctx, action: "security.scan.start.all", targetType: "site", targetLabel: "tüm siteler",
  });
  return NextResponse.json({ ok: true, message: "Tüm siteler için tarama başlatıldı" });
}
