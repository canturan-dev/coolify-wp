export const dynamic = "force-dynamic";

import { NextResponse } from "next/server";
import { requireAuth, requirePermission, HttpError } from "@/lib/rbac";
import { db } from "@/lib/db";
import { wpSite } from "@/lib/db/schema";
import { eq } from "drizzle-orm";
import { getHostingStackInfo, addDomainRouting, checkDomainDns } from "@/lib/shared-hosting";
import { getSslCertInfo } from "@/lib/ssl-cert";
import { logActivity } from "@/lib/activity";

/**
 * POST /api/sites/[id]/ssl/retry — Faz 25.
 * Sonradan DNS eklenen sitelerde SSL alınamama sorununu çözer: domain'in
 * artık sunucunun gerçek IP'sine işaret ettiğini doğrular, ardından Traefik'in
 * Let's Encrypt ACME doğrulamasını YENİDEN denemesi için domain routing'i
 * tekrar uygular (idempotent — zaten ekliyse sadece servisi yeniden başlatır).
 */
export async function POST(_req: Request, { params }: { params: Promise<{ id: string }> }) {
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
  if (site.hostingMode !== "shared") {
    return NextResponse.json(
      { error: "SSL yeniden deneme şu an sadece paylaşımlı hosting modundaki siteler için kullanılabilir" },
      { status: 400 }
    );
  }

  const stack = await getHostingStackInfo();
  if (!stack) return NextResponse.json({ error: "Hosting stack bağlı değil" }, { status: 400 });

  const dnsCheck = await checkDomainDns(site.domain, stack.coolifyServerIp);
  if (!dnsCheck.matches) {
    return NextResponse.json(
      {
        error: `DNS henüz sunucu IP'sine (${stack.coolifyServerIp}) işaret etmiyor (bulunan: ${
          dnsCheck.resolvedIps.join(", ") || dnsCheck.error || "kayıt bulunamadı"
        }). Domain'inizin A kaydını bu IP'ye yönlendirip birkaç dakika sonra tekrar deneyin.`,
        dnsCheck,
      },
      { status: 400 }
    );
  }

  try {
    // İdempotent: domain zaten ekliyse sadece Coolify servisini yeniden
    // başlatır — bu, Traefik'in ACME (Let's Encrypt) doğrulamasını
    // DNS artık doğru olduğu için YENİDEN denemesini tetikler.
    await addDomainRouting(stack, site.domain);
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : "Domain routing yenilenemedi" }, { status: 500 });
  }

  // Traefik'in yeniden başlayıp ACME handshake'ini tamamlaması için kısa bekleme
  await new Promise((r) => setTimeout(r, 8000));
  const ssl = await getSslCertInfo(site.domain);

  await logActivity({
    ctx,
    action: "site.ssl.retry",
    targetType: "site",
    targetId: site.id,
    targetLabel: site.domain,
  });

  return NextResponse.json({ dnsCheck, ssl });
}
