export const dynamic = "force-dynamic";

import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { securityScan } from "@/lib/db/schema";
import { eq } from "drizzle-orm";
import { requireAuth, requirePermission, HttpError } from "@/lib/rbac";
import { logActivity } from "@/lib/activity";

/**
 * DELETE — çalışan bir taramayı "iptal edildi" olarak işaretler.
 *
 * NOT: Arka planda SSH üzerinden çalışan gerçek `clamscan`/`wp eval`
 * sürecini uzaktan ÖLDÜRMEZ (fire-and-forget mimaride elde bir process
 * handle'ı yok) — sadece kullanıcının panelde "kilitli" kalmasını önler
 * (site/tümünü tara butonları tekrar aktif olur). Süreç kendi haline
 * bırakılır, en fazla 90 dk sonra watchdog zaten kendini "failed" yapar.
 */
export async function DELETE(
  _req: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  let ctx;
  try {
    ctx = await requireAuth();
    requirePermission(ctx, "security.scan");
  } catch (e) {
    if (e instanceof HttpError) return NextResponse.json({ error: e.message }, { status: e.status });
    throw e;
  }

  const { id } = await params;
  const scan = await db.query.securityScan.findFirst({ where: eq(securityScan.id, id) });
  if (!scan) return NextResponse.json({ error: "Tarama bulunamadı" }, { status: 404 });
  if (scan.status !== "running") {
    return NextResponse.json({ error: "Sadece çalışan bir tarama iptal edilebilir" }, { status: 400 });
  }

  await db.update(securityScan)
    .set({ status: "failed", errorMessage: "Kullanıcı tarafından iptal edildi", completedAt: new Date() })
    .where(eq(securityScan.id, id));

  await logActivity({ ctx, action: "security.scan.cancel", targetType: "site", targetId: scan.siteId, targetLabel: scan.siteId });
  return NextResponse.json({ ok: true });
}
