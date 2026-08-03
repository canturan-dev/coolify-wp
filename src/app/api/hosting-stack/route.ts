export const dynamic = "force-dynamic";

import { NextResponse } from "next/server";
import { getHostingStackInfo, connectHostingStack, setPhpMyAdminDomain } from "@/lib/shared-hosting";
import { normalizeDomain } from "@/lib/domain";
import { db } from "@/lib/db";
import { wpSite } from "@/lib/db/schema";
import { eq } from "drizzle-orm";
import { requireAuth, requirePermission, HttpError } from "@/lib/rbac";
import { logActivity } from "@/lib/activity";

/** GET /api/hosting-stack — Paylaşımlı Hosting Container durumu (site/migration
 * sayfaları "bağlı mı?" kontrolü için okuyor — admin olmayan roller de erişebilmeli,
 * içerik zaten hassas değil: sadece configured/serviceUuid/IP, şifre yok) */
export async function GET() {
  try {
    requirePermission(await requireAuth(), "read");
  } catch (e) {
    if (e instanceof HttpError) return NextResponse.json({ error: e.message }, { status: e.status });
    throw e;
  }

  const stack = await getHostingStackInfo();
  const sharedSites = stack
    ? await db.select({ id: wpSite.id, domain: wpSite.domain }).from(wpSite).where(eq(wpSite.hostingMode, "shared"))
    : [];

  return NextResponse.json({
    configured: !!stack,
    stack,
    siteCount: sharedSites.length,
    sites: sharedSites,
  });
}

/**
 * POST /api/hosting-stack
 *  - action olmadan: docker-compose.allinone.yml deploy edildikten sonra
 *    o kaynağın Coolify servis UUID'sini panele kaydeder.
 *  - action: "set-pma-domain": phpMyAdmin servisine domain ataması (Traefik label patch)
 */
export async function POST(req: Request) {
  let ctx;
  try {
    ctx = await requireAuth();
    requirePermission(ctx, "settings.write");
  } catch (e) {
    if (e instanceof HttpError) return NextResponse.json({ error: e.message }, { status: e.status });
    throw e;
  }

  const body = await req.json().catch(() => ({})) as {
    action?: string;
    domain?: string;
    serviceUuid?: string;
    serverUuid?: string;
    coolifyServerIp?: string;
    mysqlRootPassword?: string;
    mysqlUser?: string;
    mysqlPassword?: string;
  };

  if (body.action === "set-pma-domain") {
    if (!body.domain) return NextResponse.json({ error: "domain gerekli" }, { status: 400 });
    let pmaDomain: string;
    try {
      pmaDomain = normalizeDomain(body.domain);
    } catch (err) {
      return NextResponse.json({ error: err instanceof Error ? err.message : "Geçersiz domain" }, { status: 400 });
    }
    const stack = await getHostingStackInfo();
    if (!stack) return NextResponse.json({ error: "Hosting stack henüz bağlanmadı" }, { status: 400 });
    try {
      await setPhpMyAdminDomain(stack, pmaDomain);
      await logActivity({ ctx, action: "settings.hosting-stack.pma-domain", targetType: "system", targetLabel: pmaDomain });
      return NextResponse.json({ ok: true });
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      return NextResponse.json({ error: msg }, { status: 500 });
    }
  }

  const { serviceUuid, serverUuid, coolifyServerIp, mysqlRootPassword, mysqlUser, mysqlPassword } = body;
  if (!serviceUuid || !serverUuid || !coolifyServerIp) {
    return NextResponse.json({ error: "serviceUuid, serverUuid ve coolifyServerIp gerekli" }, { status: 400 });
  }
  if (!mysqlRootPassword || !mysqlUser || !mysqlPassword) {
    return NextResponse.json({ error: "Bu pakete ait MySQL bilgileri (root şifre, kullanıcı, şifre) gerekli" }, { status: 400 });
  }

  try {
    const info = await connectHostingStack(serviceUuid, serverUuid, coolifyServerIp, {
      rootPassword: mysqlRootPassword,
      user: mysqlUser,
      password: mysqlPassword,
    });
    await logActivity({ ctx, action: "settings.hosting-stack.connect", targetType: "system", targetLabel: coolifyServerIp });
    return NextResponse.json({ ok: true, stack: info });
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}
